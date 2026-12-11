// Заявки с витрины и сообщения ученик↔учитель (за сессией учителя).
package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
	"valschool/internal/mail"
	"valschool/internal/notify"
	"valschool/internal/store"
)

func (s *Server) routeApplications(r chi.Router) {
	r.Route("/applications", func(r chi.Router) {
		r.Get("/", s.listApplications)
		r.Post("/{id}/accept", s.acceptApplication)
		r.Post("/{id}/decline", s.declineApplication)
	})
	r.Get("/notifications", s.notifications)
	r.Get("/notifications/list", s.listNotifications)
	r.Post("/notifications/read", s.readNotification)
	r.Post("/notifications/read-all", s.readAllNotifications)
	r.Route("/messages", func(r chi.Router) {
		r.Get("/threads", s.teacherThreads)
	})
	r.Route("/students/{id}/messages", func(r chi.Router) {
		r.Get("/", s.teacherMessages)
		r.Post("/", s.teacherSendMessage)
	})
}

// teacherThreads — сводка переписок для списка «Сообщения».
func (s *Server) teacherThreads(w http.ResponseWriter, r *http.Request) {
	list, err := s.db.TeacherThreads(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить переписки")
		return
	}
	if list == nil {
		list = []store.ThreadInfo{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"threads": list})
}

func (s *Server) listApplications(w http.ResponseWriter, r *http.Request) {
	list, err := s.db.ListApplications(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить заявки")
		return
	}
	if list == nil {
		list = []store.Application{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) acceptApplication(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	app, err := s.db.ApplicationByID(r.Context(), id)
	if err != nil || app == nil {
		writeErr(w, http.StatusNotFound, "заявка не найдена")
		return
	}
	if app.Status != "new" {
		writeErr(w, http.StatusConflict, "заявка уже обработана")
		return
	}
	// из заявки делаем ученика: почта из формы = логин, пароль генерируем и шлём письмом
	note := "заявка с витрины: " + app.Contact
	var (
		st      *store.Student
		pwd     string
		mailed  bool
	)
	if strings.Contains(app.Contact, "@") && !strings.Contains(app.Contact, " ") {
		password, perr := store.NewFourDigits()
		if perr == nil {
			hash, herr := auth.HashPassword(password)
			if herr == nil {
				st, err = s.db.CreateStudentFull(r.Context(), app.Name, app.Contact, note, hash)
				if err == nil {
					pwd = password
					mailed = s.mailer.Enabled()
					s.mailLetter(r.Context(), app.Contact, mail.Letter{
						StudentName: app.Name, Login: app.Contact, Password: password, LoginURL: s.emailLoginURL(st.ID),
					})
				}
			}
		}
		if st == nil {
			// почта занята или что-то пошло не так — прежний путь (личная ссылка и код)
			st, err = s.db.CreateStudent(r.Context(), app.Name, note)
		}
	} else {
		st, err = s.db.CreateStudent(r.Context(), app.Name, note)
	}
	if err != nil || st == nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать ученика")
		return
	}
	ok, err = s.db.SetApplicationStatus(r.Context(), id, "accepted", st.ID)
	if err != nil || !ok {
		writeErr(w, http.StatusInternalServerError, "не удалось обновить заявку")
		return
	}
	s.hub.Publish("teacher", notify.Event{Kind: "applications"})
	writeJSON(w, http.StatusCreated, map[string]any{
		"student": st, "password": pwd, "mailed": mailed,
	})
}

func (s *Server) declineApplication(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	ok, err := s.db.SetApplicationStatus(r.Context(), id, "declined", 0)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось обновить заявку")
		return
	}
	if !ok {
		writeErr(w, http.StatusConflict, "заявка уже обработана")
		return
	}
	s.hub.Publish("teacher", notify.Event{Kind: "applications"})
	writeJSON(w, http.StatusOK, map[string]string{"status": "declined"})
}

// notifications — счётчики для бейджей: новые заявки + непрочитанные сообщения
// + непрочитанные уведомления (колокольчик).
func (s *Server) notifications(w http.ResponseWriter, r *http.Request) {
	apps, err := s.db.NewApplicationCount(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	msgs, err := s.db.UnreadMessagesForTeacher(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	tid, _ := auth.TeacherID(r.Context())
	notes, _ := s.db.UnreadNotificationCount(r.Context(), tid)
	writeJSON(w, http.StatusOK, map[string]int{
		"newApplications": apps, "unreadMessages": msgs, "homework": notes,
	})
}

// listNotifications — список уведомлений колокольчика (свежие сверху).
func (s *Server) listNotifications(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	list, err := s.db.ListNotifications(r.Context(), tid, 50)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if list == nil {
		list = []store.Notification{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) readNotification(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	var req struct {
		ID int64 `json:"id"`
	}
	if !decodeJSON(w, r, &req) || req.ID <= 0 {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.MarkNotificationRead(r.Context(), tid, req.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отметить")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) readAllNotifications(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	if err := s.db.MarkAllNotificationsRead(r.Context(), tid); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отметить")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) teacherMessages(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	list, err := s.db.ListStudentMessages(r.Context(), id, "teacher")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить сообщения")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) teacherSendMessage(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Text string `json:"text"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" || len([]rune(text)) > 4000 {
		writeErr(w, http.StatusBadRequest, "сообщение: от 1 до 4000 символов")
		return
	}
	m, err := s.db.SendMessage(r.Context(), id, "teacher", text)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить")
		return
	}
	// ученику — мгновенно в кабинет
	if data, jerr := json.Marshal(m); jerr == nil {
		s.hub.Publish(fmt.Sprintf("student:%d", id), notify.Event{Kind: "message", Data: data})
	}
	writeJSON(w, http.StatusCreated, m)
}
