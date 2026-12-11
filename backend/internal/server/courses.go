// CRUD курсов/модулей/уроков и порядок перетаскиванием. Всё за авторизацией.
package server

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
	"valschool/internal/blocks"
	"valschool/internal/check"
	"valschool/internal/store"
)

func (s *Server) routeCourseFolders(r chi.Router) {
	r.Route("/course-folders", func(r chi.Router) {
		r.Get("/", s.listCourseFolders)
		r.Post("/", s.createCourseFolder)
		r.Route("/{id}", func(r chi.Router) {
			r.Patch("/", s.renameCourseFolder)
			r.Delete("/", s.deleteCourseFolder)
			r.Post("/courses", s.addCoursesToFolder)
		})
	})
}

func (s *Server) listCourseFolders(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	list, err := s.db.ListCourseFolders(r.Context(), tid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить папки")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) createCourseFolder(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	var req struct {
		Name string `json:"name"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	name := strings.TrimSpace(req.Name)
	if name == "" {
		name = "Папка"
	}
	if len(name) > 100 {
		writeErr(w, http.StatusBadRequest, "название папки: до 100 символов")
		return
	}
	f, err := s.db.CreateCourseFolder(r.Context(), tid, name)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать папку")
		return
	}
	writeJSON(w, http.StatusOK, f)
}

func (s *Server) renameCourseFolder(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Name     *string `json:"name"`
		CoverURL *string `json:"coverUrl"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Name != nil {
		name := strings.TrimSpace(*req.Name)
		if name == "" || len(name) > 100 {
			writeErr(w, http.StatusBadRequest, "название папки: от 1 до 100 символов")
			return
		}
		if err := s.db.RenameCourseFolder(r.Context(), tid, id, name); err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось переименовать папку")
			return
		}
	}
	if req.CoverURL != nil {
		if err := s.db.SetCourseFolderCover(r.Context(), tid, id, strings.TrimSpace(*req.CoverURL)); err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось сохранить обложку папки")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) deleteCourseFolder(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.DeleteCourseFolder(r.Context(), tid, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить папку")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) addCoursesToFolder(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		CourseIDs []int64 `json:"courseIds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.db.AddCoursesToFolder(r.Context(), tid, id, req.CourseIDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось положить курсы в папку")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// setCourseFolder — PUT /courses/{id}/folder {folderId|null}: убрать/положить курс в папку.
func (s *Server) setCourseFolder(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		FolderID *int64 `json:"folderId"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if err := s.db.SetCourseFolder(r.Context(), id, req.FolderID); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось изменить папку курса")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) routePreview(r chi.Router) {
	r.Post("/blocks/{id}/preview-check", s.previewCheck)
}

// previewCheck — тот же расчёт, что у ученика, но ничего не сохраняем:
// нужно, чтобы режим предпросмотра вёл себя как настоящий урок.
func (s *Server) previewCheck(w http.ResponseWriter, r *http.Request) {
	blockID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Answer json.RawMessage `json:"answer"`
		Index  *int            `json:"index"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.Answer) == 0 {
		writeErr(w, http.StatusBadRequest, "пустой ответ")
		return
	}
	block, err := s.db.BlockByID(r.Context(), blockID)
	if err != nil || block == nil {
		writeErr(w, http.StatusNotFound, "задание не найдено")
		return
	}
	if !blocks.AutoCheckable(block.Type) {
		writeJSON(w, http.StatusOK, map[string]any{"status": "pending"})
		return
	}
	res, err := check.Answer(block.Type, req.Answer, block.Answer, block.Payload)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	status := "auto_fail"
	if res.OK {
		status = "auto_ok"
	}
	resp := map[string]any{"status": status, "ok": res.OK, "fields": res.Fields}
	if block.Type == "columns" && req.Index != nil && *req.Index >= 0 && *req.Index < len(res.Fields) && !res.Fields[*req.Index] {
		var ans struct {
			Columns []int `json:"columns"`
		}
		if json.Unmarshal(block.Answer, &ans) == nil && *req.Index < len(ans.Columns) {
			resp["correctColumn"] = ans.Columns[*req.Index]
		}
	}
	if block.Type == "test" && len(res.Correct) > 0 {
		resp["correct"] = json.RawMessage(res.Correct)
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) routeCourses(r chi.Router) {
	r.Route("/courses", func(r chi.Router) {
		r.Get("/", s.listCourses)
		r.Post("/", s.createCourse)
		r.Put("/order", s.reorderCourses)
		r.Route("/{id}", func(r chi.Router) {
			r.Put("/folder", s.setCourseFolder)
			r.Get("/", s.getCourse)
			r.Patch("/", s.updateCourse)
			r.Delete("/", s.deleteCourse)
			r.Post("/modules", s.createModule)
			r.Put("/modules/order", s.reorderModules)
		})
		r.Route("/modules/{id}", func(r chi.Router) {
			r.Patch("/", s.updateModule)
			r.Delete("/", s.deleteModule)
			r.Post("/lessons", s.createLesson)
			r.Put("/lessons/order", s.reorderLessons)
		})
		r.Route("/lessons/{id}", func(r chi.Router) {
			r.Get("/", s.getLesson)
			r.Patch("/", s.updateLesson)
			r.Delete("/", s.deleteLesson)
			r.Post("/duplicate", s.duplicateLesson)
			r.Get("/zoom", s.getLessonZoom)
			r.Post("/zoom", s.createLessonZoom)
			r.Get("/zoom/sdk", s.getLessonZoomSDK)
		})
	})
}

func pathID(r *http.Request, name string) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, name), 10, 64)
	return id, err == nil && id > 0
}

func decodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(dst); err != nil {
		writeErr(w, http.StatusBadRequest, "не понял запрос")
		return false
	}
	return true
}

func cleanTitle(w http.ResponseWriter, title string) (string, bool) {
	title = strings.TrimSpace(title)
	if title == "" || len(title) > 200 {
		writeErr(w, http.StatusBadRequest, "название: от 1 до 200 символов")
		return "", false
	}
	return title, true
}

func (s *Server) listCourses(w http.ResponseWriter, r *http.Request) {
	courses, err := s.db.ListCourses(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить курсы")
		return
	}
	if courses == nil {
		courses = []store.Course{}
	}
	writeJSON(w, http.StatusOK, courses)
}

func (s *Server) createCourse(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Title       string `json:"title"`
		Description string `json:"description"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	title, ok := cleanTitle(w, req.Title)
	if !ok {
		return
	}
	req.Description = strings.TrimSpace(req.Description)
	c, err := s.db.CreateCourse(r.Context(), title, req.Description)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать курс")
		return
	}
	writeJSON(w, http.StatusCreated, c)
}

func (s *Server) getCourse(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	tree, err := s.db.GetCourseTree(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить курс")
		return
	}
	if tree == nil {
		writeErr(w, http.StatusNotFound, "курс не найден")
		return
	}
	writeJSON(w, http.StatusOK, tree)
}

func (s *Server) updateCourse(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Title       string `json:"title"`
		Description string `json:"description"`
		CoverURL    string `json:"coverUrl"` // обложка-плитка (/media/…), пусто — монограмма
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	title, ok := cleanTitle(w, req.Title)
	if !ok {
		return
	}
	req.Description = strings.TrimSpace(req.Description)
	req.CoverURL = strings.TrimSpace(req.CoverURL)
	if len(req.CoverURL) > 300 {
		writeErr(w, http.StatusBadRequest, "обложка: слишком длинная ссылка")
		return
	}
	c, err := s.db.UpdateCourse(r.Context(), id, title, req.Description, req.CoverURL)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	if c == nil {
		writeErr(w, http.StatusNotFound, "курс не найден")
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) deleteCourse(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	found, err := s.db.DeleteCourse(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !found {
		writeErr(w, http.StatusNotFound, "курс не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) reorderCourses(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []int64 `json:"ids"`
	}
	if !decodeJSON(w, r, &req) || len(req.IDs) == 0 {
		return
	}
	if err := s.db.ReorderCourses(r.Context(), req.IDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить порядок")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) createModule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Title    string `json:"title"`
		ParentID int64  `json:"parentId"` // >0 — секция внутри этого модуля
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	title, ok := cleanTitle(w, req.Title)
	if !ok {
		return
	}
	// секция должна лежать в модуле того же курса и быть корневой
	if req.ParentID > 0 {
		parent, err := s.db.GetModule(r.Context(), req.ParentID)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "база недоступна")
			return
		}
		if parent == nil || parent.CourseID != id || parent.ParentID != 0 {
			writeErr(w, http.StatusBadRequest, "секцию можно создать только внутри модуля")
			return
		}
	}
	m, err := s.db.CreateModule(r.Context(), id, title, req.ParentID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать модуль")
		return
	}
	writeJSON(w, http.StatusCreated, m)
}

func (s *Server) updateModule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Title    string  `json:"title"`
		CoverURL *string `json:"coverUrl"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	title, ok := cleanTitle(w, req.Title)
	if !ok {
		return
	}
	cover := req.CoverURL
	if cover != nil {
		v := strings.TrimSpace(*cover)
		if v != "" && !strings.HasPrefix(v, "/media/") && !strings.HasPrefix(v, "http") {
			writeErr(w, http.StatusBadRequest, "картинка должна быть файлом из медиатеки")
			return
		}
		cover = &v
	}
	m, err := s.db.UpdateModule(r.Context(), id, title, cover)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	if m == nil {
		writeErr(w, http.StatusNotFound, "модуль не найден")
		return
	}
	writeJSON(w, http.StatusOK, m)
}

func (s *Server) deleteModule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	found, err := s.db.DeleteModule(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !found {
		writeErr(w, http.StatusNotFound, "модуль не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) reorderModules(w http.ResponseWriter, r *http.Request) {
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
	if err := s.db.ReorderModules(r.Context(), id, req.IDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить порядок")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) createLesson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Title string `json:"title"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	title, ok := cleanTitle(w, req.Title)
	if !ok {
		return
	}
	l, err := s.db.CreateLesson(r.Context(), id, title)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать урок")
		return
	}
	writeJSON(w, http.StatusCreated, l)
}

func (s *Server) getLesson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	l, err := s.db.GetLesson(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить урок")
		return
	}
	if l == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	writeJSON(w, http.StatusOK, l)
}

func (s *Server) updateLesson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Title        string  `json:"title"`
		Published    bool    `json:"published"`
		TimeLimitSec int     `json:"timeLimitSec"` // минутный лимит в секундах, 0 = без таймера
		CoverURL     *string         `json:"coverUrl"`
		Description  *string         `json:"description"`
		Tags         json.RawMessage `json:"tags"`
		Options      json.RawMessage `json:"options"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	title, ok := cleanTitle(w, req.Title)
	if !ok {
		return
	}
	if req.TimeLimitSec < 0 || req.TimeLimitSec > 4*3600 {
		writeErr(w, http.StatusBadRequest, "лимит времени: от 0 до 4 часов")
		return
	}
	cover := req.CoverURL
	if cover != nil {
		v := strings.TrimSpace(*cover)
		if v != "" && !strings.HasPrefix(v, "/media/") && !strings.HasPrefix(v, "http") {
			writeErr(w, http.StatusBadRequest, "картинка должна быть файлом из медиатеки")
			return
		}
		cover = &v
	}
	var description *string
	if req.Description != nil {
		v := strings.TrimSpace(*req.Description)
		if len([]rune(v)) > 2000 {
			writeErr(w, http.StatusBadRequest, "описание: до 2000 символов")
			return
		}
		description = &v
	}
	var tags, options json.RawMessage
	if len(req.Tags) > 0 && string(req.Tags) != "null" {
		tags = req.Tags
	}
	if len(req.Options) > 0 && string(req.Options) != "null" {
		options = req.Options
	}
	l, err := s.db.UpdateLesson(r.Context(), id, title, req.Published, req.TimeLimitSec, cover, description, tags, options)
	if err != nil {
		log.Printf("урок %d: сохранение: %v", id, err)
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	if l == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	writeJSON(w, http.StatusOK, l)
}

func (s *Server) duplicateLesson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	// тело необязательно: {moduleId} — копировать в модуль другого курса
	var req struct {
		ModuleID int64 `json:"moduleId"`
	}
	if r.ContentLength > 0 {
		if !decodeJSON(w, r, &req) {
			return
		}
	}
	l, err := s.db.DuplicateLesson(r.Context(), id, req.ModuleID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось скопировать урок")
		return
	}
	if l == nil {
		writeErr(w, http.StatusNotFound, "урок или модуль не найден")
		return
	}
	writeJSON(w, http.StatusCreated, l)
}

func (s *Server) deleteLesson(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	found, err := s.db.DeleteLesson(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !found {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) reorderLessons(w http.ResponseWriter, r *http.Request) {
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
	if err := s.db.ReorderLessons(r.Context(), id, req.IDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить порядок")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
