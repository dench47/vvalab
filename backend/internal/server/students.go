// Ученики и их доступ: таблица, токен-ссылки, курсы, точечные уроки.
package server

import (
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
	"valschool/internal/mail"
	"valschool/internal/store"
)

func (s *Server) routeStudents(r chi.Router) {
	r.Get("/lessons/published", s.publishedLessons) // для выбора точечных уроков
	r.Route("/students", func(r chi.Router) {
		r.Get("/", s.listStudents)
		r.Post("/", s.createStudent)
		r.Get("/access/{id}", s.studentAccess)
		r.Route("/{id}", func(r chi.Router) {
			r.Patch("/", s.updateStudent)
			r.Delete("/", s.deleteStudent)
			r.Post("/token/regenerate", s.regenerateToken)
			r.Put("/courses/{cid}", s.grantCourse)
			r.Delete("/courses/{cid}", s.revokeCourse)
			r.Put("/lessons/{lid}", s.assignLesson)
			r.Delete("/lessons/{lid}", s.unassignLesson)
			r.Delete("/answers/{lid}", s.resetLessonProgress)
			r.Get("/lessons/{lid}/answers", s.studentLessonAnswers)
		})
	})
}

// studentLessonAnswers — комната ДЗ: урок с блоками (без ответов) и всеми
// сабмиссиями этого ученика — учитель смотрит работу и проверяет на месте.
func (s *Server) studentLessonAnswers(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	lid, ok := pathID(r, "lid")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id урока")
		return
	}
	lesson, blocks, subs, err := s.db.StudentLesson(r.Context(), id, lid)
	if err != nil || lesson == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	if blocks == nil {
		blocks = []store.Block{}
	}
	if subs == nil {
		subs = []store.Submission{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"lesson": lesson, "blocks": blocks, "submissions": subs,
	})
}

func (s *Server) listStudents(w http.ResponseWriter, r *http.Request) {
	list, err := s.db.ListStudents(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить учеников")
		return
	}
	if list == nil {
		list = []store.Student{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createStudent(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name  string `json:"name"`
		Email string `json:"email"`
		Note  string `json:"note"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Name == "" || len([]rune(req.Name)) > 100 {
		writeErr(w, http.StatusBadRequest, "имя: от 1 до 100 символов")
		return
	}
	// без почты — прежний быстрый путь (личная ссылка и код), как «Добавить ученика»
	if req.Email == "" {
		st, err := s.db.CreateStudent(r.Context(), req.Name, strings.TrimSpace(req.Note))
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось создать ученика")
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"student": st})
		return
	}
	if !strings.Contains(req.Email, "@") || len(req.Email) > 200 {
		writeErr(w, http.StatusBadRequest, "укажите корректную почту")
		return
	}
	// почта преподавателя зарезервирована: с неё входит только учитель
	if t, _ := s.db.TeacherByEmail(r.Context(), req.Email); t != nil {
		writeErr(w, http.StatusBadRequest, "это почта преподавателя — укажите почту ученика")
		return
	}
	if existing, _, err := s.db.StudentAuthByEmail(r.Context(), req.Email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "ученик с этой почтой уже есть")
		return
	}
	// ящик проверяем ДО создания: иначе письмо уйдёт в никуда и вернётся отбивкой
	if s.mailer.Enabled() && s.mailer.VerifyRecipient(req.Email) == mail.VerifyMissing {
		writeErr(w, http.StatusBadRequest, "такого ящика не существует — проверьте почту ученика")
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
	st, err := s.db.CreateStudentFull(r.Context(), req.Name, req.Email, strings.TrimSpace(req.Note), hash)
	if err != nil {
		if errors.Is(err, store.ErrEmailTaken) {
			writeErr(w, http.StatusConflict, "ученик с этой почтой уже есть")
			return
		}
		writeErr(w, http.StatusInternalServerError, "не удалось создать ученика")
		return
	}
	s.mailLetter(r.Context(), st.Email, mail.Letter{
		StudentName: st.Name, Login: st.Email, Password: password, LoginURL: s.emailLoginURL(st.ID),
	})
	writeJSON(w, http.StatusCreated, map[string]any{
		"student":  st,
		"password": password,
		"mailed":   s.mailer.Enabled(),
	})
}

func (s *Server) updateStudent(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Name   string `json:"name"`
		Note   string `json:"note"`
		Active *bool  `json:"active"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || len(req.Name) > 100 {
		writeErr(w, http.StatusBadRequest, "имя: от 1 до 100 символов")
		return
	}
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	st, err := s.db.UpdateStudent(r.Context(), id, req.Name, strings.TrimSpace(req.Note), active)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	if st == nil {
		writeErr(w, http.StatusNotFound, "ученик не найден")
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) deleteStudent(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	found, err := s.db.DeleteStudent(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !found {
		writeErr(w, http.StatusNotFound, "ученик не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) regenerateToken(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	st, err := s.db.RegenerateToken(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось обновить ссылку")
		return
	}
	if st == nil {
		writeErr(w, http.StatusNotFound, "ученик не найден")
		return
	}
	writeJSON(w, http.StatusOK, st)
}

// studentAccess — что выдано ученику: id курсов и уроков.
func (s *Server) studentAccess(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	courses, err := s.db.StudentCourseIDs(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить доступ")
		return
	}
	lessons, err := s.db.StudentAssignmentIDs(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить доступ")
		return
	}
	if courses == nil {
		courses = []int64{}
	}
	if lessons == nil {
		lessons = []int64{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"courseIds": courses, "lessonIds": lessons})
}

func (s *Server) grantCourse(w http.ResponseWriter, r *http.Request) {
	id, cid, ok := twoPathIDs(r, "id", "cid")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.GrantCourse(r.Context(), id, cid); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось выдать курс")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) revokeCourse(w http.ResponseWriter, r *http.Request) {
	id, cid, ok := twoPathIDs(r, "id", "cid")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.RevokeCourse(r.Context(), id, cid); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось убрать курс")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) assignLesson(w http.ResponseWriter, r *http.Request) {
	id, lid, ok := twoPathIDs(r, "id", "lid")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.AssignLesson(r.Context(), id, lid); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось назначить урок")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) unassignLesson(w http.ResponseWriter, r *http.Request) {
	id, lid, ok := twoPathIDs(r, "id", "lid")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.UnassignLesson(r.Context(), id, lid); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось убрать урок")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) publishedLessons(w http.ResponseWriter, r *http.Request) {
	list, err := s.db.ListPublishedLessons(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить уроки")
		return
	}
	if list == nil {
		list = []store.FlatLesson{}
	}
	writeJSON(w, http.StatusOK, list)
}

// resetLessonProgress — пересдача: убрать ответы ученика по уроку.
func (s *Server) resetLessonProgress(w http.ResponseWriter, r *http.Request) {
	id, lid, ok := twoPathIDs(r, "id", "lid")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	n, err := s.db.ResetLessonProgress(r.Context(), id, lid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сбросить ответы")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "removed": n})
}

func twoPathIDs(r *http.Request, a, b string) (int64, int64, bool) {
	ida, ok := pathID(r, a)
	if !ok {
		return 0, 0, false
	}
	idb, ok := pathID(r, b)
	if !ok {
		return 0, 0, false
	}
	return ida, idb, true
}
