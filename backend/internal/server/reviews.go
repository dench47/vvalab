// Очередь проверки учителя, прослушивание голосов, прогресс.
package server

import (
	"fmt"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
	"valschool/internal/notify"
	"valschool/internal/store"
)

func (s *Server) routeReviews(r chi.Router) {
	r.Get("/reviews", s.listReviews)
	r.Get("/reviews/homework", s.listPendingHomework)
	r.Get("/progress/lessons/{id}", s.progressByLesson)
	r.Get("/progress/students/{id}", s.progressByStudent)
	r.Get("/submissions/{id}/media", s.submissionMedia)
	r.Post("/submissions/{id}/check", s.checkSubmission)
	r.Post("/blocks/{id}/reset-answers", s.resetBlockAnswers)
	r.Get("/export", s.exportZip)
}

func (s *Server) listReviews(w http.ResponseWriter, r *http.Request) {
	// пока единственный статус — pending; параметр оставлен для будущего
	list, err := s.db.PendingReviews(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить очередь")
		return
	}
	if list == nil {
		list = []store.ReviewItem{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) checkSubmission(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Score   int    `json:"score"`
		Comment string `json:"comment"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Score < 0 || req.Score > 100 {
		writeErr(w, http.StatusBadRequest, "балл: от 0 до 100")
		return
	}
	sub, err := s.db.CheckSubmission(r.Context(), id, req.Score, strings.TrimSpace(req.Comment))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить оценку")
		return
	}
	if sub == nil {
		writeErr(w, http.StatusNotFound, "ответ не найден или уже проверен")
		return
	}
	// ученику — «проверено» прилетает мгновенно
	s.hub.Publish(fmt.Sprintf("student:%d", sub.StudentID), notify.Event{Kind: "graded"})
	writeJSON(w, http.StatusOK, sub)
}

// submissionMedia — голос ученика: только авторизованному учителю (ПДн).
func (s *Server) submissionMedia(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	sub, err := s.db.SubmissionByID(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось найти ответ")
		return
	}
	if sub == nil || sub.MediaPath == "" {
		http.NotFound(w, r)
		return
	}
	// media_path генерировали мы, но на всякий случай не выпускаем за пределы uploads
	if r.URL.Query().Get("format") == "mp3" {
		s.serveSubmissionMP3(w, r, sub.ID, sub.MediaPath)
		return
	}
	clean := filepath.Clean("/" + sub.MediaPath)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	if s.blob != nil {
		http.Redirect(w, r, s.blob.PublicURL(strings.TrimPrefix(clean, "/")), http.StatusFound)
		return
	}
	http.ServeFile(w, r, filepath.Join(s.cfg.UploadsDir, clean))
}

func (s *Server) progressByLesson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	list, err := s.db.ProgressByLesson(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить прогресс")
		return
	}
	if list == nil {
		list = []store.LessonProgress{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) progressByStudent(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	list, err := s.db.ProgressByStudent(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить прогресс")
		return
	}
	if list == nil {
		list = []store.LessonProgress{}
	}
	writeJSON(w, http.StatusOK, list)
}

// resetBlockAnswers — «Сбросить ответы» из меню упражнения: стирает все ответы
// учеников по блоку, чтобы задание снова стало новым.
func (s *Server) resetBlockAnswers(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	n, err := s.db.DeleteSubmissionsByBlock(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сбросить ответы")
		return
	}
	// сброс ответов чистит и комментарии к упражнению
	if _, err := s.db.DeleteCommentsByBlock(r.Context(), id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сбросить комментарии")
		return
	}
	// и черновики (эссе/заметки), чтобы старый текст не всплывал после сброса
	if err := s.db.DeleteHomeworkDraftsByBlock(r.Context(), id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сбросить черновики")
		return
	}
	// у обеих сторон точки и ответы чистятся без перезагрузки
	if block, err := s.db.BlockByID(r.Context(), id); err == nil && block != nil {
		classIDs, _ := s.db.ClassesForLesson(r.Context(), block.LessonID)
		for _, cid := range classIDs {
			s.classHub.broadcast(cid, map[string]any{"type": "submission-reset", "blockId": id})
			// комментарии и синяя точка чистятся этим же кадром — без задержки
			s.classHub.broadcast(cid, map[string]any{"type": "comments-reset", "blockId": id})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": n})
}

func (s *Server) listPendingHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	list, err := s.db.ListPendingClassHomework(r.Context(), tid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить домашние работы")
		return
	}
	if list == nil {
		list = []store.PendingHomework{}
	}
	writeJSON(w, http.StatusOK, list)
}
