// Расписание: занятия учителя (создать/список/правка/удаление).
package server

import (
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"valschool/internal/store"
)

func (s *Server) routeSchedule(r chi.Router) {
	r.Route("/schedule", func(r chi.Router) {
		r.Get("/", s.listSchedule)
		r.Post("/", s.createSlot)
		r.Route("/{id}", func(r chi.Router) {
			r.Patch("/", s.updateSlot)
			r.Delete("/", s.deleteSlot)
		})
	})
}

type slotRequest struct {
	Title    string `json:"title"`
	StartsAt string `json:"startsAt"` // RFC3339 или "2006-01-02T15:04"
	Minutes  int    `json:"minutes"`
	Student  *int64 `json:"studentId"`
	LinkURL  string `json:"linkUrl"`
	Note     string `json:"note"`
}

var slotTimeFormats = []string{time.RFC3339, "2006-01-02T15:04"}

func parseSlotTime(v string) (time.Time, bool) {
	v = strings.TrimSpace(v)
	for _, f := range slotTimeFormats {
		if t, err := time.Parse(f, v); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}

func (s *Server) listSchedule(w http.ResponseWriter, r *http.Request) {
	upcoming := r.URL.Query().Get("scope") != "past"
	list, err := s.db.ListSchedule(r.Context(), time.Now(), upcoming)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить расписание")
		return
	}
	if list == nil {
		list = []store.ScheduleSlot{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createSlot(w http.ResponseWriter, r *http.Request) {
	var req slotRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	slot, ok := s.validateSlot(w, req)
	if !ok {
		return
	}
	created, err := s.db.CreateSlot(r.Context(), slot)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить занятие")
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) updateSlot(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req slotRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	slot, ok := s.validateSlot(w, req)
	if !ok {
		return
	}
	updated, err := s.db.UpdateSlot(r.Context(), id, slot)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить занятие")
		return
	}
	if updated == nil {
		writeErr(w, http.StatusNotFound, "занятие не найдено")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) deleteSlot(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	found, err := s.db.DeleteSlot(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !found {
		writeErr(w, http.StatusNotFound, "занятие не найдено")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) validateSlot(w http.ResponseWriter, req slotRequest) (*store.ScheduleSlot, bool) {
	req.Title = strings.TrimSpace(req.Title)
	if req.Title == "" || len(req.Title) > 200 {
		writeErr(w, http.StatusBadRequest, "название: от 1 до 200 символов")
		return nil, false
	}
	starts, ok := parseSlotTime(req.StartsAt)
	if !ok {
		writeErr(w, http.StatusBadRequest, "дата/время не поняты")
		return nil, false
	}
	if req.Minutes < 15 || req.Minutes > 480 {
		req.Minutes = 60
	}
	req.LinkURL = strings.TrimSpace(req.LinkURL)
	if req.LinkURL != "" && !strings.HasPrefix(req.LinkURL, "http") {
		writeErr(w, http.StatusBadRequest, "ссылка должна начинаться с http")
		return nil, false
	}
	return &store.ScheduleSlot{
		Title:    req.Title,
		StartsAt: starts,
		Minutes:  req.Minutes,
		StudentID: req.Student,
		LinkURL:  req.LinkURL,
		Note:     strings.TrimSpace(req.Note),
	}, true
}
