// Онбординг учеников: ссылка-приглашение и ручное создание
// с логином (почтой) и паролем. Ученик сам не регистрируется.
package server

import (
	"context"
	"time"
	"log"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
	"valschool/internal/mail"
	"valschool/internal/store"
)

func (s *Server) routeOnboardingPublic(r chi.Router) {
	r.Get("/public/invite/{code}", s.publicInvite)
	r.Post("/public/join/start", s.publicJoinStart)
	r.Post("/public/join/verify", s.publicJoinVerify)
}

func (s *Server) routeOnboardingTeacher(r chi.Router) {
	r.Get("/invite", s.teacherInvite)
	r.Post("/invite/email", s.teacherInviteEmail)
	r.Get("/classes/{id}/invite", s.classInvite)
	r.Post("/classes/{id}/invite/email", s.classInviteEmail)
	r.Post("/students/{id}/password", s.resetStudentPassword)
	r.Get("/students/email-taken", s.studentEmailTaken)
}

// loginURL — адрес страницы входа в письмах.
func (s *Server) loginURL() string {
	base := strings.TrimRight(s.cfg.PublicBaseURL, "/")
	if base == "" {
		return "/"
	}
	return base + "/"
}

func (s *Server) inviteURL(code string) string {
	base := strings.TrimRight(s.cfg.PublicBaseURL, "/")
	return base + "/join/" + code
}

// mailLetter — отправить письмо с данными входа (ошибку не валим: учитель и так видит пароль).
func (s *Server) mailLetter(ctx context.Context, to string, l mail.Letter) {
	if !s.mailer.Enabled() || strings.TrimSpace(to) == "" {
		return
	}
	if name, err := s.db.TeacherName(ctx); err == nil && name != "" {
		l.TeacherName = name
	}
	if err := s.mailer.SendLetter(to, l); err != nil {
		log.Printf("mail: %v", err)
	}
}

// teacherInvite — общая ссылка-приглашение учителя (как «Создать ученика»:
// ученик регистрируется сам и появляется в списке «Ученики», без класса).
func (s *Server) teacherInvite(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.TeacherID(r.Context()); !ok {
		writeErr(w, http.StatusUnauthorized, "нужен вход в кабинет")
		return
	}
	code, err := s.db.InviteForTeacher(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать ссылку")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"code": code,
		"url":  s.inviteURL(code),
		"mail": s.mailer.Enabled(),
	})
}

// teacherInviteEmail — отправить общую ссылку-приглашение на почту.
func (s *Server) teacherInviteEmail(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.TeacherID(r.Context()); !ok {
		writeErr(w, http.StatusUnauthorized, "нужен вход в кабинет")
		return
	}
	var req struct {
		Email string `json:"email"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	to := strings.ToLower(strings.TrimSpace(req.Email))
	if !strings.Contains(to, "@") {
		writeErr(w, http.StatusBadRequest, "укажите почту ученика")
		return
	}
	if t, _ := s.db.TeacherByEmail(r.Context(), to); t != nil {
		writeErr(w, http.StatusBadRequest, "это почта преподавателя — укажите почту ученика")
		return
	}
	if s.mailer.Enabled() && s.mailer.VerifyRecipient(to) == mail.VerifyMissing {
		writeErr(w, http.StatusBadRequest, "такого ящика не существует — проверьте адрес")
		return
	}
	code, err := s.db.InviteForTeacher(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать ссылку")
		return
	}
	name, _ := s.db.TeacherName(r.Context())
	if !s.mailer.Enabled() {
		writeJSON(w, http.StatusOK, map[string]any{"sent": false, "url": s.inviteURL(code)})
		return
	}
	if err := s.mailer.SendInvite(to, mail.Invite{TeacherName: name, ClassName: "", InviteURL: s.inviteURL(code)}); err != nil {
		log.Printf("mail: invite: %v", err)
		writeJSON(w, http.StatusOK, map[string]any{"sent": false, "url": s.inviteURL(code)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": true})
}

// classInvite — ссылка-приглашение класса (создаётся при первом запросе).
func (s *Server) classInvite(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if c, err := s.db.GetClass(r.Context(), tid, classID); err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	code, err := s.db.InviteForClass(r.Context(), classID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать ссылку")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"code": code,
		"url":  s.inviteURL(code),
		"mail": s.mailer.Enabled(),
	})
}

// classInviteEmail — отправить приглашение на почту (как «Скопировать для отправки»
// — письмо уходит на указанный адрес).
func (s *Server) classInviteEmail(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, classID)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		Email string `json:"email"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	to := strings.ToLower(strings.TrimSpace(req.Email))
	if !strings.Contains(to, "@") {
		writeErr(w, http.StatusBadRequest, "укажите почту ученика")
		return
	}
	if s.mailer.Enabled() && s.mailer.VerifyRecipient(to) == mail.VerifyMissing {
		writeErr(w, http.StatusBadRequest, "такого ящика не существует — проверьте адрес")
		return
	}
	code, err := s.db.InviteForClass(r.Context(), classID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать ссылку")
		return
	}
	name, _ := s.db.TeacherName(r.Context())
	inv := mail.Invite{TeacherName: name, ClassName: c.Name, InviteURL: s.inviteURL(code)}
	if !s.mailer.Enabled() {
		writeJSON(w, http.StatusOK, map[string]any{"sent": false, "url": s.inviteURL(code)})
		return
	}
	if err := s.mailer.SendInvite(to, inv); err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"sent": false, "url": s.inviteURL(code)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": true})
}

// resetStudentPassword — новый пароль ученику (учитель видит его один раз).
func (s *Server) resetStudentPassword(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	st, err := s.db.StudentByID(r.Context(), id)
	if err != nil || st == nil {
		writeErr(w, http.StatusNotFound, "ученик не найден")
		return
	}
	if strings.TrimSpace(st.Email) == "" {
		writeErr(w, http.StatusBadRequest, "сначала укажите почту ученика")
		return
	}
	password, err := store.NewFourDigits()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать пароль")
		return
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить пароль")
		return
	}
	if err := s.db.SetStudentPassword(r.Context(), id, hash); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить пароль")
		return
	}
	s.mailLetter(r.Context(), st.Email, mail.Letter{StudentName: st.Name, Login: st.Email, Password: password, LoginURL: s.emailLoginURL(st.ID)})
	writeJSON(w, http.StatusOK, map[string]any{
		"email":    st.Email,
		"password": password,
		"mailed":   s.mailer.Enabled(),
	})
}

// studentEmailTaken — занята ли почта (для подсказки в форме).
func (s *Server) studentEmailTaken(w http.ResponseWriter, r *http.Request) {
	email := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("email")))
	if email == "" {
		writeJSON(w, http.StatusOK, map[string]any{"taken": false})
		return
	}
	st, _, err := s.db.StudentAuthByEmail(r.Context(), email)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"taken": st != nil})
}

// publicInvite — данные для страницы /join/{code}.
func (s *Server) publicInvite(w http.ResponseWriter, r *http.Request) {
	code := chi.URLParam(r, "code")
	_, className, err := s.db.InviteByCode(r.Context(), code)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	exists, err := s.db.InviteExists(r.Context(), code)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if !exists {
		writeErr(w, http.StatusNotFound, "приглашение не найдено или устарело")
		return
	}
	name, _ := s.db.TeacherName(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"teacherName": name,
		"className":   className,
	})
}

// publicJoinStart — шаг 1: ученик вводит почту, ему уходит 4-значный код.
func (s *Server) publicJoinStart(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code  string `json:"code"`
		Email string `json:"email"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if !strings.Contains(email, "@") || len(email) > 200 {
		writeErr(w, http.StatusBadRequest, "укажите почту")
		return
	}
	_, className, err := s.db.InviteByCode(r.Context(), req.Code)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	exists, err2 := s.db.InviteExists(r.Context(), req.Code)
	if err2 != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if !exists {
		writeErr(w, http.StatusNotFound, "приглашение не найдено или устарело")
		return
	}
	if t, _ := s.db.TeacherByEmail(r.Context(), email); t != nil {
		writeErr(w, http.StatusBadRequest, "это почта преподавателя — с неё входит только учитель")
		return
	}
	if existing, _, err := s.db.StudentAuthByEmail(r.Context(), email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "аккаунт с этой почтой уже есть — войдите по паролю")
		return
	}
	if s.mailer.VerifyRecipient(email) == mail.VerifyMissing {
		writeErr(w, http.StatusBadRequest, "такого ящика не существует — проверьте почту")
		return
	}
	if !s.mailer.Enabled() {
		writeErr(w, http.StatusServiceUnavailable, "отправка писем не настроена — попросите преподавателя создать аккаунт вручную")
		return
	}
	digit, err := store.NewFourDigits()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать код")
		return
	}
	hash, err := auth.HashPassword(digit)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить код")
		return
	}
	// имя до первого входа — из почты (потом ученик меняет в профиле)
	name := email
	if at := strings.Index(email, "@"); at > 0 {
		name = email[:at]
	}
	if len([]rune(name)) > 100 {
		name = string([]rune(name)[:100])
	}
	if err := s.db.StartSignup(r.Context(), req.Code, email, name, hash, 15*time.Minute); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить код")
		return
	}
	teacherName, _ := s.db.TeacherName(r.Context())
	if err := s.mailer.SendCode(email, mail.Code{
		TeacherName: teacherName,
		ClassName:   className,
		Email:       email,
		Code:        digit,
		JoinURL:     s.cfg.PublicBaseURL + "/join/" + req.Code,
	}); err != nil {
		log.Printf("mail: code: %v", err)
		writeErr(w, http.StatusBadGateway, "не удалось отправить письмо — попробуйте ещё раз")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": true, "email": email})
}

// publicJoinVerify — шаг 2: ввод 4-значного кода, аккаунт создаётся и попадает в класс.
func (s *Server) publicJoinVerify(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code  string `json:"code"`
		Email string `json:"email"`
		Digit string `json:"digit"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	digit := strings.TrimSpace(req.Digit)
	classID, _, err := s.db.InviteByCode(r.Context(), req.Code)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	exists, err2 := s.db.InviteExists(r.Context(), req.Code)
	if err2 != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if !exists {
		writeErr(w, http.StatusNotFound, "приглашение не найдено или устарело")
		return
	}
	signup, err := s.db.SignupByEmail(r.Context(), req.Code, email)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if signup == nil {
		writeErr(w, http.StatusNotFound, "код не найден — запросите новый")
		return
	}
	if signup.Expired {
		_ = s.db.DeleteSignup(r.Context(), signup.ID)
		writeErr(w, http.StatusGone, "код истёк — запросите новый")
		return
	}
	if signup.Attempts >= 5 {
		_ = s.db.DeleteSignup(r.Context(), signup.ID)
		writeErr(w, http.StatusTooManyRequests, "слишком много попыток — запросите новый код")
		return
	}
	ok, err := auth.VerifyPassword(digit, signup.CodeHash)
	if err != nil || !ok {
		_ = s.db.BumpSignupAttempts(r.Context(), signup.ID)
		writeErr(w, http.StatusUnauthorized, "неверный код")
		return
	}
	// код становится паролем ученика, хеш уже есть
	st, err := s.db.CreateStudentFull(r.Context(), signup.Name, signup.Email, "", signup.CodeHash)
	if err != nil {
		if errors.Is(err, store.ErrEmailTaken) {
			if existing, _, e := s.db.StudentAuthByEmail(r.Context(), email); e == nil && existing != nil {
				_ = s.db.AddClassStudents(r.Context(), classID, []int64{existing.ID})
				_ = s.db.DeleteSignup(r.Context(), signup.ID)
				writeErr(w, http.StatusConflict, "аккаунт с этой почтой уже есть — войдите по паролю")
				return
			}
		}
		writeErr(w, http.StatusInternalServerError, "не удалось создать аккаунт")
		return
	}
	if classID > 0 {
		if err := s.db.AddClassStudents(r.Context(), classID, []int64{st.ID}); err != nil {
			writeErr(w, http.StatusInternalServerError, "аккаунт создан, но класс не привязался — попросите преподавателя добавить вас")
			return
		}
	}
	_ = s.db.DeleteSignup(r.Context(), signup.ID)
	writeJSON(w, http.StatusCreated, map[string]any{"token": st.Token, "name": st.Name, "email": st.Email})
}
