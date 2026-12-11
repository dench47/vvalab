// Логин/логаут учителя и middleware авторизации.
package server

import (
	"fmt"
	"net/url"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
)

func (s *Server) routeAuth(r chi.Router) {
	r.Post("/auth/login", s.login)
	r.Post("/auth/email-login", s.emailLogin)
	r.Post("/auth/logout", s.logout)
	r.Get("/auth/me", s.requireAuth(s.me))
	r.Patch("/auth/me", s.requireAuth(s.updateProfile))
	r.Post("/auth/password", s.requireAuth(s.changePassword))
}

// emailLogin — вход по ссылке из письма (подтверждение владения почтой).
func (s *Server) emailLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token string `json:"token"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	id, ok := auth.ParseEmailLogin(s.cfg.SessionSecret, req.Token, time.Now())
	if !ok {
		writeErr(w, http.StatusUnauthorized, "ссылка недействительна или устарела")
		return
	}
	st, err := s.db.StudentByID(r.Context(), id)
	if err != nil || st == nil {
		writeErr(w, http.StatusNotFound, "аккаунт не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"role": "student", "token": st.Token, "name": st.Name, "email": st.Email,
	})
}

// emailLoginURL — ссылка для письма: сразу пускает ученика в кабинет.
func (s *Server) emailLoginURL(studentID int64) string {
	return s.cfg.PublicBaseURL + "/?el=" + url.QueryEscape(auth.SignEmailLogin(s.cfg.SessionSecret, studentID, time.Now()))
}

// updateProfile — имя/бренд и тексты витрины.
func (s *Server) updateProfile(w http.ResponseWriter, r *http.Request) {
	id, _ := auth.TeacherID(r.Context())
	var req struct {
		Name      *string `json:"name"`
		BrandName *string `json:"brandName"`
		Tagline   *string `json:"tagline"`
		About     *string `json:"about"`
		Contacts  *string `json:"contacts"`
		PhotoURL  *string `json:"photoUrl"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Name != nil {
		if err := s.db.UpdateTeacherName(r.Context(), id, strings.TrimSpace(*req.Name)); err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
			return
		}
	}
	if req.BrandName != nil {
		name := strings.TrimSpace(*req.BrandName)
		if len([]rune(name)) > 100 {
			writeErr(w, http.StatusBadRequest, "имя/бренд: до 100 символов")
			return
		}
		if err := s.db.UpdateTeacherBrand(r.Context(), id, name); err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
			return
		}
	}
	if req.Tagline != nil || req.About != nil || req.Contacts != nil || req.PhotoURL != nil {
		t, err := s.db.TeacherByID(r.Context(), id)
		if err != nil || t == nil {
			writeErr(w, http.StatusNotFound, "учитель не найден")
			return
		}
		tagline, about, contacts, photo := t.Tagline, t.About, t.Contacts, t.PhotoURL
		if req.Tagline != nil {
			v, ok := clip("слоган", strings.TrimSpace(*req.Tagline), 200)
			if !ok {
				writeErr(w, http.StatusBadRequest, v)
				return
			}
			tagline = v
		}
		if req.About != nil {
			v, ok := clip("о себе", strings.TrimSpace(*req.About), 5000)
			if !ok {
				writeErr(w, http.StatusBadRequest, v)
				return
			}
			about = v
		}
		if req.Contacts != nil {
			v, ok := clip("контакты", strings.TrimSpace(*req.Contacts), 1000)
			if !ok {
				writeErr(w, http.StatusBadRequest, v)
				return
			}
			contacts = v
		}
		if req.PhotoURL != nil {
			photo = strings.TrimSpace(*req.PhotoURL)
			if photo != "" && !strings.HasPrefix(photo, "/media/") {
				writeErr(w, http.StatusBadRequest, "фото: сначала загрузите файл")
				return
			}
		}
		if err := s.db.UpdateTeacherLanding(r.Context(), id, tagline, about, contacts, photo); err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
			return
		}
	}
	t, err := s.db.TeacherByID(r.Context(), id)
	if err != nil || t == nil {
		writeErr(w, http.StatusNotFound, "учитель не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": t.ID, "email": t.Email, "name": t.Name, "brandName": t.BrandName,
		"tagline": t.Tagline, "about": t.About, "contacts": t.Contacts, "photoUrl": t.PhotoURL,
	})
}

// clip обрезает/валидирует строку витрины; при превышении возвращает текст ошибки.
func clip(field, v string, max int) (string, bool) {
	if len([]rune(v)) > max {
		return fmt.Sprintf("%s: до %d символов", field, max), false
	}
	return v, true
}

// changePassword — смена пароля с проверкой текущего.
func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	id, _ := auth.TeacherID(r.Context())
	var req struct {
		Current string `json:"current"`
		Next    string `json:"next"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.Next) < 8 {
		writeErr(w, http.StatusBadRequest, "новый пароль: минимум 8 символов")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), dbTimeout)
	defer cancel()
	t, err := s.db.TeacherByID(ctx, id)
	if err != nil || t == nil {
		writeErr(w, http.StatusNotFound, "учитель не найден")
		return
	}
	ok, err := auth.VerifyPassword(req.Current, t.PasswordHash)
	if err != nil || !ok {
		writeErr(w, http.StatusUnauthorized, "текущий пароль неверен")
		return
	}
	hash, err := auth.HashPassword(req.Next)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	if err := s.db.UpdateTeacherPassword(ctx, id, hash); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// requireAuth пускает дальше только запросы с валидной кукой учителя.
func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(auth.CookieName)
		if err == nil {
			if id, ok := auth.ParseSession(s.cfg.SessionSecret, c.Value, time.Now()); ok {
				next(w, r.WithContext(auth.WithTeacherID(r.Context(), id)))
				return
			}
		}
		writeErr(w, http.StatusUnauthorized, "нужен вход в кабинет")
	}
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var req credentials
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "не понял запрос")
		return
	}
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Email == "" || req.Password == "" {
		writeErr(w, http.StatusBadRequest, "укажите email и пароль")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), dbTimeout)
	defer cancel()

	t, err := s.db.TeacherByEmail(ctx, req.Email)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if t != nil {
		ok, err := auth.VerifyPassword(req.Password, t.PasswordHash)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "проблема с хешем пароля")
			return
		}
		if !ok {
			writeErr(w, http.StatusUnauthorized, "неверный email или пароль")
			return
		}
	} else {
		// не учитель — пробуем ученика (у него логин = почта, пароль выдал учитель)
		st, hash, err := s.db.StudentAuthByEmail(ctx, req.Email)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "база недоступна")
			return
		}
		ok := false
		if st != nil && hash != "" {
			ok, err = auth.VerifyPassword(req.Password, hash)
			if err != nil {
				ok = false
			}
		}
		if st == nil || !ok {
			writeErr(w, http.StatusUnauthorized, "неверный email или пароль")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"role": "student", "token": st.Token, "name": st.Name, "email": st.Email,
		})
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     auth.CookieName,
		Value:    auth.SignSession(s.cfg.SessionSecret, t.ID, time.Now()),
		Path:     "/",
		MaxAge:   int(auth.SessionTTL.Seconds()),
		HttpOnly: true,
		Secure:   r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
		SameSite: http.SameSiteLaxMode,
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"id": t.ID, "email": t.Email, "name": t.Name, "brandName": t.BrandName,
	})
}

func (s *Server) logout(w http.ResponseWriter, _ *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name: auth.CookieName, Value: "", Path: "/", MaxAge: -1, HttpOnly: true,
	})
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	id, _ := auth.TeacherID(r.Context())
	ctx, cancel := context.WithTimeout(r.Context(), dbTimeout)
	defer cancel()
	t, err := s.db.TeacherByID(ctx, id)
	if err != nil || t == nil {
		writeErr(w, http.StatusUnauthorized, "учитель не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"id": t.ID, "email": t.Email, "name": t.Name, "brandName": t.BrandName,
	})
}
