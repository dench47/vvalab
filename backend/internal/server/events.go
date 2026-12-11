// SSE-потоки мгновенных событий: /api/events — учитель (за сессией),
// /api/s/{token}/events — ученик. Клиенты фронтенда подписываются
// EventSource'ом и обновляют бейджи/треды без перезагрузки.
package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

func (s *Server) routeEvents(r chi.Router) {
	r.Get("/events", s.teacherEvents)
}

// teacherEvents — поток событий учителя (сообщения, заявки, проверка).
func (s *Server) teacherEvents(w http.ResponseWriter, r *http.Request) {
	s.serveSSE(w, r, "teacher")
}

// studentEvents — поток событий ученика (ответы учителя, оценки).
func (s *Server) studentEvents(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	s.serveSSE(w, r, fmt.Sprintf("student:%d", st.ID))
}

func (s *Server) serveSSE(w http.ResponseWriter, r *http.Request, topic string) {
	fl, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "стриминг недоступен")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no") // прокси не буферизуют

	ch := s.hub.Subscribe(topic)
	defer s.hub.Unsubscribe(topic, ch)

	// приветствие + heartbeat, чтобы соединение не рвалось молча
	fmt.Fprint(w, "event: hello\ndata: {}\n\n")
	fl.Flush()

	beat := time.NewTicker(25 * time.Second)
	defer beat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-beat.C:
			fmt.Fprint(w, ": ping\n\n")
			fl.Flush()
		case ev := <-ch:
			data, _ := json.Marshal(ev)
			fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.Kind, data)
			fl.Flush()
		}
	}
}
