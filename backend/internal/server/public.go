// Публичные (без авторизации) эндпоинты: витрина, заявка, вход ученика по коду.
package server

import (
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"valschool/internal/notify"
)

func (s *Server) routePublic(r chi.Router) {
	r.Get("/public/brand", s.publicBrand)
	r.Post("/public/apply", s.publicApply)
	r.Post("/public/enter", s.publicEnter)
	r.Get("/tts", s.tts)
}

func (s *Server) publicBrand(w http.ResponseWriter, r *http.Request) {
	t, err := s.db.PublicTeacher(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить витрину")
		return
	}
	writeJSON(w, http.StatusOK, t)
}

// publicApply — «стать учеником» с витрины: имя + контакт + комментарий.
func (s *Server) publicApply(w http.ResponseWriter, r *http.Request) {
	if !allowByRate(r.RemoteAddr, 10) {
		writeErr(w, http.StatusTooManyRequests, "слишком часто — попробуйте через минуту")
		return
	}
	var req struct {
		Name    string `json:"name"`
		Email   string `json:"email"`
		Contact string `json:"contact"` // старые формы: телефон/мессенджер
		Note    string `json:"note"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Email == "" {
		req.Email = strings.TrimSpace(req.Contact)
	}
	req.Note = strings.TrimSpace(req.Note)
	if req.Name == "" || len([]rune(req.Name)) > 100 {
		writeErr(w, http.StatusBadRequest, "укажите имя (до 100 символов)")
		return
	}
	// витрина принимает не только почту: телефон/Telegram/WhatsApp тоже контакт
	if req.Email == "" || len([]rune(req.Email)) > 200 {
		writeErr(w, http.StatusBadRequest, "укажите телефон, Telegram/WhatsApp или почту")
		return
	}
	req.Contact = req.Email
	if len([]rune(req.Note)) > 1000 {
		writeErr(w, http.StatusBadRequest, "комментарий: до 1000 символов")
		return
	}
	app, err := s.db.CreateApplication(r.Context(), req.Name, req.Contact, req.Note)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить заявку")
		return
	}
	// учителю: бейдж в кабинете и телеграм
	s.hub.Publish("teacher", notify.Event{Kind: "applications"})
	noteLine := ""
	if req.Note != "" {
		noteLine = "\n«" + req.Note + "»"
	}
	s.notifyTelegram("Новая заявка с сайта!\n" + req.Name + "\n" + req.Contact + noteLine)
	writeJSON(w, http.StatusCreated, app)
}

// publicEnter — вход ученика по короткому коду → персональный токен.
func (s *Server) publicEnter(w http.ResponseWriter, r *http.Request) {
	if !allowByRate(r.RemoteAddr, 20) {
		writeErr(w, http.StatusTooManyRequests, "слишком часто — попробуйте через минуту")
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.Code))
	if code == "" || len(code) > 10 {
		writeErr(w, http.StatusNotFound, "код не найден — проверьте у преподавателя")
		return
	}
	st, err := s.db.StudentByEntryCode(r.Context(), code)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if st == nil {
		writeErr(w, http.StatusNotFound, "код не найден — проверьте у преподавателя")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": st.Token})
}

// rate — простое окно на IP для публичных форм (без внешних зависимостей).
var rate = struct {
	mu sync.Mutex
	h  map[string][]time.Time
}{h: map[string][]time.Time{}}

func allowByRate(ip string, limit int) bool {
	now := time.Now()
	rate.mu.Lock()
	defer rate.mu.Unlock()
	old := rate.h[ip]
	keep := old[:0]
	for _, t := range old {
		if now.Sub(t) < time.Minute {
			keep = append(keep, t)
		}
	}
	if len(keep) >= limit {
		rate.h[ip] = keep
		return false
	}
	rate.h[ip] = append(keep, now)
	if len(rate.h) > 1000 { // не копим таблицу навсегда
		rate.h = map[string][]time.Time{ip: rate.h[ip]}
	}
	return true
}
