// Блоки урока: API конструктора. Валидация payload/answer — internal/blocks.
package server

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"

	"valschool/internal/blocks"
	"valschool/internal/store"
)

func (s *Server) routeBlocks(r chi.Router) {
	r.Route("/lessons/{id}/blocks", func(r chi.Router) {
		r.Get("/", s.listBlocks)
		r.Post("/", s.createBlock)
		r.Put("/order", s.reorderBlocks)
	})
	r.Route("/blocks/{id}", func(r chi.Router) {
		r.Patch("/", s.updateBlock)
		r.Delete("/", s.deleteBlock)
		r.Post("/move", s.moveBlock)
		r.Post("/copy", s.copyBlock)
		r.Post("/hidden", s.setBlockHidden)
		r.Put("/settings", s.setBlockSettings)
		r.Post("/split", s.setBlockSplit)
	})
}

type blockRequest struct {
	Type         string          `json:"type"`
	Payload      json.RawMessage `json:"payload"`
	Answer       json.RawMessage `json:"answer"`
	MaxAttempts  *int            `json:"maxAttempts"`  // 3 по умолчанию, 0 = без ограничений
	Workbook     *bool           `json:"workbook"`     // блок «Упражнений для ДЗ», а не ленты секций
	AfterBlockID *int64          `json:"afterBlockId"` // позиция вставки: нет = в конец, 0 = в начало, id = после блока
	SplitWithPrev bool           `json:"splitWithPrev"` // справа от предыдущего условия
	Draft         bool           `json:"draft"`        // создать пустой черновик до заполнения формы
}

func (r blockRequest) attempts(fallback int) (int, bool) {
	if r.MaxAttempts == nil {
		return fallback, true
	}
	v := *r.MaxAttempts
	if v < 0 || v > 20 {
		return 0, false
	}
	return v, true
}

func (s *Server) listBlocks(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	list, err := s.db.ListBlocks(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить блоки")
		return
	}
	if list == nil {
		list = []store.Block{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createBlock(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req blockRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Type == "" {
		writeErr(w, http.StatusBadRequest, "не указан тип блока")
		return
	}
	lesson, err := s.db.GetLesson(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось найти урок")
		return
	}
	if lesson == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	payload, answer := req.Payload, req.Answer
	if req.Draft {
		if len(payload) == 0 { payload = []byte("{}") }
		if !json.Valid(payload) { writeErr(w, http.StatusBadRequest, "кривой payload"); return }
		if len(answer) > 0 && !json.Valid(answer) { writeErr(w, http.StatusBadRequest, "кривой answer"); return }
	} else {
		var err error
		payload, answer, err = blocks.Validate(req.Type, req.Payload, req.Answer)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	maxAttempts, ok := req.attempts(3)
	if !ok {
		writeErr(w, http.StatusBadRequest, "попыток: от 0 (без лимита) до 20")
		return
	}
	workbook := req.Workbook != nil && *req.Workbook
	afterID := int64(-1)
	if req.AfterBlockID != nil {
		afterID = *req.AfterBlockID
		if afterID < 0 {
			writeErr(w, http.StatusBadRequest, "afterBlockId не может быть отрицательным")
			return
		}
		if afterID > 0 {
			anchor, err := s.db.BlockByID(r.Context(), afterID)
			if err != nil {
				writeErr(w, http.StatusInternalServerError, "не удалось найти блок-якорь")
				return
			}
			if anchor == nil || anchor.LessonID != id {
				writeErr(w, http.StatusBadRequest, "блок-якорь не найден")
				return
			}
		}
	}
	b, err := s.db.CreateBlock(r.Context(), id, req.Type, payload, answer, maxAttempts, workbook, req.SplitWithPrev, afterID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать блок")
		return
	}
	s.broadcastBlocks(r.Context(), id)
	writeJSON(w, http.StatusCreated, b)
}

func (s *Server) updateBlock(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req blockRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	existing, err := s.db.BlockByID(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось найти блок")
		return
	}
	if existing == nil {
		writeErr(w, http.StatusNotFound, "блок не найден")
		return
	}
	// тип можно сменить: редактор при смене шаблона присылает type вместе
	// с дефолтными payload/answer нового шаблона; без type тип остаётся прежним
	typ := existing.Type
	if req.Type != "" {
		typ = req.Type
	}
	payload, answer, err := blocks.Validate(typ, req.Payload, req.Answer)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	maxAttempts, ok := req.attempts(existing.MaxAttempts)
	if !ok {
		writeErr(w, http.StatusBadRequest, "попыток: от 0 (без лимита) до 20")
		return
	}
	b, err := s.db.UpdateBlock(r.Context(), id, typ, payload, answer, maxAttempts)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить блок")
		return
	}
	// правка упражнения — сразу у всех, кто открыл урок/домашку: без F5
	s.broadcastBlocks(r.Context(), existing.LessonID)
	writeJSON(w, http.StatusOK, b)
}

func (s *Server) deleteBlock(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	b, _ := s.db.BlockByID(r.Context(), id)
	found, err := s.db.DeleteBlock(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !found {
		writeErr(w, http.StatusNotFound, "блок не найден")
		return
	}
	if b != nil {
		s.broadcastBlocks(r.Context(), b.LessonID)
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) reorderBlocks(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		IDs []int64 `json:"ids"`
	}
	if !decodeJSON(w, r, &req) || len(req.IDs) == 0 {
		return
	}
	if err := s.db.ReorderBlocks(r.Context(), id, req.IDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить порядок")
		return
	}
	s.broadcastBlocks(r.Context(), id)
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// moveBlock — «Переместить упражнение…»: блок уезжает в конец другого урока.
func (s *Server) moveBlock(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		LessonID    int64 `json:"lessonId"`
		AfterBlockID int64 `json:"afterBlockId"`
		Workbook    bool  `json:"workbook"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LessonID <= 0 {
		writeErr(w, http.StatusBadRequest, "не выбран урок")
		return
	}
	if lesson, err := s.db.GetLesson(r.Context(), req.LessonID); err != nil || lesson == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	src, err := s.db.BlockByID(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusNotFound, "упражнение не найдено")
		return
	}
	after := int64(-1)
	if req.AfterBlockID > 0 {
		after = req.AfterBlockID
	}
	workbook := src.Workbook || req.Workbook
	if _, err := s.db.CreateBlock(r.Context(), req.LessonID, src.Type, src.Payload, src.Answer, src.MaxAttempts, workbook, false, after); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось перенести упражнение")
		return
	}
	if _, err := s.db.DeleteBlock(r.Context(), id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось убрать исходное упражнение")
		return
	}
	s.broadcastBlocks(r.Context(), req.LessonID)
	if src.LessonID != req.LessonID {
		s.broadcastBlocks(r.Context(), src.LessonID)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// setBlockSettings — настройки упражнения: скрытость, автопроверка, время.
func (s *Server) setBlockSettings(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Hidden       bool   `json:"hidden"`
		AutoCheck    string `json:"autoCheck"`
		TimeLimitSec int    `json:"timeLimitSec"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.AutoCheck == "" {
		req.AutoCheck = "during"
	}
	if req.AutoCheck != "during" && req.AutoCheck != "after" {
		writeErr(w, http.StatusBadRequest, "автопроверка: during или after")
		return
	}
	if req.TimeLimitSec < 0 || req.TimeLimitSec > 3600 {
		writeErr(w, http.StatusBadRequest, "время: 0–3600 секунд")
		return
	}
	raw, _ := json.Marshal(map[string]any{"autoCheck": req.AutoCheck, "timeLimitSec": req.TimeLimitSec})
	b, err := s.db.SetBlockSettings(r.Context(), id, raw, req.Hidden)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить настройки")
		return
	}
	if b == nil {
		writeErr(w, http.StatusNotFound, "упражнение не найдено")
		return
	}
	s.broadcastBlocks(r.Context(), b.LessonID)
	writeJSON(w, http.StatusOK, b)
}

func (s *Server) setBlockHidden(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Hidden bool `json:"hidden"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	b, err := s.db.SetBlockHidden(r.Context(), id, req.Hidden)
	if err != nil || b == nil {
		writeErr(w, http.StatusNotFound, "упражнение не найдено")
		return
	}
	if classes, err := s.db.ClassesForLesson(r.Context(), b.LessonID); err == nil {
		for _, classID := range classes {
			s.classHub.broadcast(classID, map[string]any{"type": "blocks"})
		}
	}
	writeJSON(w, http.StatusOK, b)
}

// copyBlock — «Копировать упражнение в…»: тот же блок создаётся в конце другого урока.
func (s *Server) copyBlock(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		LessonID     int64 `json:"lessonId"`
		AfterBlockID int64 `json:"afterBlockId"`
		Workbook     bool  `json:"workbook"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LessonID <= 0 {
		writeErr(w, http.StatusBadRequest, "не выбран урок")
		return
	}
	if lesson, err := s.db.GetLesson(r.Context(), req.LessonID); err != nil || lesson == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	src, err := s.db.BlockByID(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusNotFound, "упражнение не найдено")
		return
	}
	// куда вставлять: в конец выбранной секции (после её последнего блока) или в ДЗ
	after := int64(-1)
	if req.AfterBlockID > 0 {
		after = req.AfterBlockID
	}
	workbook := src.Workbook || req.Workbook
	created, err := s.db.CreateBlock(r.Context(), req.LessonID, src.Type, src.Payload, src.Answer, src.MaxAttempts, workbook, false, after)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось скопировать упражнение")
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (s *Server) setBlockSplit(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		SplitWithPrev bool `json:"splitWithPrev"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	b, err := s.db.SetBlockSplit(r.Context(), id, req.SplitWithPrev)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось изменить разворот")
		return
	}
	if b == nil {
		writeErr(w, http.StatusNotFound, "блок не найден")
		return
	}
	s.broadcastBlocks(r.Context(), b.LessonID)
	writeJSON(w, http.StatusOK, b)
}

// broadcastBlocks — «блоки урока изменились» всем классам, где урок закреплён
// или выдан домашкой: правки и сброс ответов появляются у обеих ролей сразу.
func (s *Server) broadcastBlocks(ctx context.Context, lessonID int64) {
	if lessonID <= 0 {
		return
	}
	classes, err := s.db.ClassesForLesson(ctx, lessonID)
	if err != nil {
		return
	}
	for _, classID := range classes {
		s.classHub.broadcast(classID, map[string]any{"type": "blocks", "lessonId": lessonID})
	}
}
