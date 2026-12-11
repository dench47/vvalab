// Интерактивный класс: CRUD класса, закрепление урока, участники, комната,
// указатель и комментарии. Живые события идут через общий SSE-hub.
package server

import (
	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"
	"io"
	"log"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"valschool/internal/auth"
	"valschool/internal/blocks"
	"valschool/internal/check"
	"valschool/internal/notify"
	"valschool/internal/store"
)

func (s *Server) routeClassroom(r chi.Router) {
	r.Route("/classes", func(r chi.Router) {
		r.Get("/", s.listClasses)
		r.Post("/", s.createClass)
		r.Get("/{id}", s.getClass)
		r.Patch("/{id}", s.renameClass)
		r.Delete("/{id}", s.deleteClass)
		r.Get("/{id}/room", s.teacherRoom)
		r.Get("/{id}/events", s.classEvents)
		r.Get("/{id}/ws", s.teacherClassWS)
		r.Post("/{id}/students", s.addClassStudents)
		r.Delete("/{id}/students/{studentId}", s.removeClassStudent)
		r.Post("/{id}/pin", s.pinClassLesson)
		r.Post("/{id}/unpin", s.unpinClassLesson)
		r.Post("/{id}/enter", s.teacherEnterRoom)
		r.Post("/{id}/leave", s.teacherLeaveRoom)
		r.Post("/{id}/pointer", s.classPointer)
		r.Post("/{id}/comments", s.addClassComment)
		r.Get("/{id}/homework", s.listClassHomework)
		r.Post("/{id}/homework", s.assignClassHomework)
		r.Put("/{id}/homework/order", s.reorderClassHomework)
		r.Put("/{id}/homework/{studentId}", s.setClassHomework)
		r.Post("/{id}/homework/{homeworkId}/review", s.reviewClassHomework)
		r.Delete("/{id}/homework/{homeworkId}", s.deleteClassHomework)
		r.Put("/{id}/homework/{homeworkId}/timer", s.setClassHomeworkTimer)
		r.Get("/{id}/homework/drafts", s.classHomeworkDrafts)
		r.Put("/{id}/homework/drafts/{blockId}", s.saveClassHomeworkDraft)
		r.Post("/{id}/students/{studentId}/blocks/{blockId}/answer", s.teacherDemoAnswer)
		r.Get("/{id}/chat", s.classChat)
		r.Post("/{id}/chat", s.sendClassChat)
		r.Get("/{id}/stats", s.classStats)
		r.Get("/{id}/lessons/{lessonId}/finish", s.classLessonFinish)
		r.Post("/{id}/lessons/{lessonId}/finish", s.finishClassLesson)
		r.Delete("/{id}/lessons/{lessonId}/finish", s.unfinishClassLesson)
	})
}

func (s *Server) listClasses(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	list, err := s.db.ListClasses(r.Context(), tid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить классы")
		return
	}
	if list == nil {
		list = []storeClass{}
	}
	writeJSON(w, http.StatusOK, list)
}

// storeClass — локальный алиас, чтобы не тянуть store в каждый ответ.
type storeClass = store.Class

func (s *Server) createClass(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	var req struct {
		Name string `json:"name"`
		Kind string `json:"kind"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || len([]rune(name)) > 120 {
		writeErr(w, http.StatusBadRequest, "название класса: от 1 до 120 символов")
		return
	}
	c, err := s.db.CreateClass(r.Context(), tid, name, req.Kind)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать класс")
		return
	}
	writeJSON(w, http.StatusCreated, c)
}

func (s *Server) getClass(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	students, err := s.db.ClassStudents(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить учеников")
		return
	}
	if students == nil {
		students = []store.ClassStudent{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"class": c, "students": students})
}

func (s *Server) renameClass(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" || len([]rune(name)) > 120 {
		writeErr(w, http.StatusBadRequest, "название класса: от 1 до 120 символов")
		return
	}
	c, err := s.db.RenameClass(r.Context(), tid, id, name)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось переименовать")
		return
	}
	if c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) deleteClass(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	ok, err := s.db.DeleteClass(r.Context(), tid, id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !ok {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) addClassStudents(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		StudentIDs []int64 `json:"studentIds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.StudentIDs) == 0 {
		writeErr(w, http.StatusBadRequest, "выберите учеников")
		return
	}
	if c.Kind == "individual" {
		students, err := s.db.ClassStudents(r.Context(), id)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось проверить класс")
			return
		}
		if len(students)+len(req.StudentIDs) > 1 {
			writeErr(w, http.StatusBadRequest, "в индивидуальном классе может быть только один ученик")
			return
		}
	}
	if err := s.db.AddClassStudents(r.Context(), id, req.StudentIDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось добавить учеников")
		return
	}
	students, _ := s.db.ClassStudents(r.Context(), id)
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "students"})
	writeJSON(w, http.StatusOK, students)
}

func (s *Server) removeClassStudent(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	sid, ok2 := pathID(r, "studentId")
	if !ok || !ok2 {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	removed, err := s.db.RemoveClassStudent(r.Context(), id, sid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить")
		return
	}
	if !removed {
		writeErr(w, http.StatusNotFound, "ученик не в классе")
		return
	}
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "students"})
	w.WriteHeader(http.StatusNoContent)
}

// teacherDemoAnswer — ответ учителя за ученика: сохраняется как ответ
// ученика с отметкой is_teacher; по умолчанию попытки ученика НЕ расходуются
// (режим включается конфигом DEMO_ANSWER_SPENDS_ATTEMPT).
func (s *Server) teacherDemoAnswer(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	studentID, ok := pathID(r, "studentId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id ученика")
		return
	}
	blockID, ok := pathID(r, "blockId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id задания")
		return
	}
	var req struct {
		Answer json.RawMessage `json:"answer"`
		Focus  *int            `json:"focus"`
	}
	if !decodeJSON(w, r, &req) || len(req.Answer) == 0 {
		writeErr(w, http.StatusBadRequest, "пустой ответ")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, classID)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), classID, studentID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "ученик не в классе")
		return
	}
	block, err := s.db.BlockByID(r.Context(), blockID)
	if err != nil || block == nil {
		writeErr(w, http.StatusNotFound, "задание не найдено")
		return
	}
	if c.PinnedLessonID == nil || *c.PinnedLessonID != block.LessonID {
		writeErr(w, http.StatusBadRequest, "этот урок не закреплён в классе")
		return
	}

	status := "pending"
	var result *check.Result
	if !blocks.AutoCheckable(block.Type) {
		writeErr(w, http.StatusBadRequest, "демо-ответ доступен только для заданий с автопроверкой")
		return
	}
	res, err := check.Answer(block.Type, req.Answer, block.Answer, block.Payload)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if res.OK {
		status = "auto_ok"
	} else {
		status = "auto_fail"
	}
	result = &res

	var fieldsJSON []byte
	if len(result.Fields) > 0 {
		fieldsJSON, _ = json.Marshal(result.Fields)
	}
	sub, fieldAttempts, err := s.db.InsertTeacherSubmission(r.Context(), studentID, block.LessonID, blockID,
		req.Answer, fieldsJSON, status, block.MaxAttempts, s.cfg.DemoAnswerSpendsAttempt, focusOf(req.Focus), block.Type)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить ответ")
		return
	}
	if sub == nil {
		writeErr(w, http.StatusConflict, "попытки закончились — сбросьте задание")
		return
	}
	if result != nil {
		if fixed := autoFillWordBank(block, result.Fields, fieldAttempts, req.Answer); string(fixed) != string(req.Answer) {
			if err := s.db.UpdateSubmissionAnswer(r.Context(), sub.ID, fixed); err == nil {
				sub.Answer = fixed
				req.Answer = fixed
			}
		}
	}
	// тот же кадр, что и обычный ответ (§17.5) + пометка демо
	s.classHub.broadcast(classID, map[string]any{
		"type":         "submission",
		"studentId":    studentID,
		"blockId":      blockID,
		"attempt":      sub.Attempt,
		"status":       status,
		"answer":       json.RawMessage(req.Answer),
		"fieldResults": json.RawMessage(fieldsJSON),
		"isTeacher":    true,
		"focusField":   focusOf(req.Focus),
		"at":           time.Now().UnixMilli(),
	})
	resp := map[string]any{"status": status, "submission": sub, "ok": result.OK}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) pinClassLesson(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		LessonID int64 `json:"lessonId"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LessonID <= 0 {
		writeErr(w, http.StatusBadRequest, "выберите урок")
		return
	}
	if err := s.db.PinClassLesson(r.Context(), tid, id, req.LessonID); err != nil {
		writeErr(w, http.StatusNotFound, "урок не найден или не опубликован")
		return
	}
	c, _ := s.db.GetClass(r.Context(), tid, id)
	// комната урока слушает WS: без этого события вкладки учителя и ученика
	// узнавали о смене урока только следующим 10-секундным опросом
	s.classHub.broadcast(id, map[string]any{"type": "pin", "lessonId": req.LessonID})
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "pin"})
	writeJSON(w, http.StatusOK, c)
}

func (s *Server) unpinClassLesson(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if err := s.db.UnpinClassLesson(r.Context(), tid, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось открепить")
		return
	}
	s.classHub.broadcast(id, map[string]any{"type": "pin", "lessonId": 0})
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "pin"})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) teacherRoom(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	// ?lesson=ID — предпросмотр урока без закрепления (ученики этот урок не видят)
	if raw := r.URL.Query().Get("lesson"); raw != "" {
		if lid, err := strconv.ParseInt(raw, 10, 64); err == nil && lid > 0 {
			room, err := s.db.ClassRoomWithLesson(r.Context(), id, lid, true, 0)
			if err != nil {
				writeErr(w, http.StatusInternalServerError, "не удалось загрузить урок для предпросмотра")
				return
			}
			if room.Lesson != nil {
				s.attachZoomSDK(r.Context(), room, 1)
			}
			writeJSON(w, http.StatusOK, room)
			return
		}
	}
	room, err := s.db.ClassRoom(r.Context(), id, true, 0)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить комнату")
		return
	}
	writeJSON(w, http.StatusOK, room)
}

func (s *Server) classEvents(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	s.serveSSE(w, r, fmt.Sprintf("class:%d", id))
}

func (s *Server) classPointer(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		TargetID string `json:"targetId"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.TargetID = strings.TrimSpace(req.TargetID)
	if req.TargetID == "" || len(req.TargetID) > 160 {
		writeErr(w, http.StatusBadRequest, "не выбран элемент")
		return
	}
	if !s.classHub.hasPupils(id) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "delivered": false})
		return
	}
	data, _ := json.Marshal(map[string]any{"targetId": req.TargetID, "at": time.Now().UnixMilli()})
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "pointer", Data: data})
	s.classHub.broadcast(id, map[string]any{"type": "pointer", "targetId": req.TargetID, "delivered": true})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "delivered": true})
}

func (s *Server) studentPresence(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	if err := s.db.TouchStudentPresence(r.Context(), st.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отметить присутствие")
		return
	}
	classes, _ := s.db.StudentClasses(r.Context(), st.ID)
	for _, c := range classes {
		s.classHub.broadcast(c.ID, map[string]any{"type": "presence", "studentId": st.ID, "inRoom": s.db.StudentInRoom(r.Context(), c.ID, st.ID)})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) studentOffline(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	if err := s.db.OfflineStudent(r.Context(), st.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось выйти")
		return
	}
	classes, _ := s.db.StudentClasses(r.Context(), st.ID)
	for _, c := range classes {
		s.classHub.broadcast(c.ID, map[string]any{"type": "presence", "studentId": st.ID, "inRoom": s.db.StudentInRoom(r.Context(), c.ID, st.ID)})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) studentClasses(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	list, err := s.db.StudentClasses(r.Context(), st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить классы")
		return
	}
	if list == nil {
		list = []storeClass{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) studentClassRoom(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	// ?lesson=ID — ученик смотрит другой урок, но только из прикреплённых к классу
	if raw := r.URL.Query().Get("lesson"); raw != "" {
		if lid, err := strconv.ParseInt(raw, 10, 64); err == nil && lid > 0 {
			// Урок мог быть назначен в ДЗ, но не «прикреплён» отдельно.
			// Комната урока должна открываться по прямой ссылке из домашки,
			// иначе после F5 страница висит на «Загружаем домашнюю работу…».
			room, err := s.db.ClassRoomWithLesson(r.Context(), id, lid, false, st.ID)
			if err == nil && room.Lesson != nil && room.Lesson.ID == lid {
				if room.Lesson != nil {
					s.attachZoomSDK(r.Context(), room, 0)
				}
				writeJSON(w, http.StatusOK, room)
				return
			}
		}
	}
	room, err := s.db.ClassRoom(r.Context(), id, false, st.ID)
	if err != nil {
		log.Printf("classroom room %d: %v", id, err)
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить комнату")
		return
	}
	writeJSON(w, http.StatusOK, room)
}

// studentAttachedLessons — «Другой урок» глазами ученика: только прикреплённые учителем уроки.
func (s *Server) studentAttachedLessons(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	rows, err := s.db.QueryContext(r.Context(), `
		select c.id, c.title, coalesce(c.cover_url,''), coalesce(c.description,''),
		       m.id, coalesce(m.title,''), coalesce(m.cover_url,''), l.id, l.title, coalesce(l.cover_url,'')
		from class_lesson cl
		join lesson l on l.id = cl.lesson_id
		join module m on m.id = l.module_id
		join course c on c.id = m.course_id
		where cl.class_id = $1
		order by c.position, c.id, m.position, m.id, l.position, l.id`, id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить уроки")
		return
	}
	defer rows.Close()
	type lessonOut struct {
		ID       int64  `json:"id"`
		Title    string `json:"title"`
		CoverURL string `json:"coverUrl,omitempty"`
	}
	type moduleOut struct {
		ID       int64       `json:"id"`
		Title    string      `json:"title"`
		CoverURL string      `json:"coverUrl,omitempty"`
		Lessons  []lessonOut `json:"lessons"`
	}
	type courseOut struct {
		ID          int64       `json:"id"`
		Title       string      `json:"title"`
		CoverURL    string      `json:"coverUrl,omitempty"`
		Description string      `json:"description,omitempty"`
		Modules     []moduleOut `json:"modules"`
	}
	var out []courseOut
	index := map[int64]int{}
	for rows.Next() {
		var cid, mid, lid int64
		var ctitle, ccover, cdesc, mtitle, mcover, ltitle, lcover string
		if err := rows.Scan(&cid, &ctitle, &ccover, &cdesc, &mid, &mtitle, &mcover, &lid, &ltitle, &lcover); err != nil {
			continue
		}
		ci, ok := index[cid]
		if !ok {
			out = append(out, courseOut{ID: cid, Title: ctitle, CoverURL: ccover, Description: cdesc, Modules: []moduleOut{}})
			ci = len(out) - 1
			index[cid] = ci
		}
		mi := -1
		for i := range out[ci].Modules {
			if out[ci].Modules[i].ID == mid {
				mi = i
				break
			}
		}
		if mi < 0 {
			out[ci].Modules = append(out[ci].Modules, moduleOut{ID: mid, Title: mtitle, CoverURL: mcover, Lessons: []lessonOut{}})
			mi = len(out[ci].Modules) - 1
		}
		out[ci].Modules[mi].Lessons = append(out[ci].Modules[mi].Lessons, lessonOut{ID: lid, Title: ltitle, CoverURL: lcover})
	}
	writeJSON(w, http.StatusOK, out)
}

// studentUploadCommentMedia — загрузка голосового комментария ученика.
func (s *Server) studentUploadCommentMedia(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxMediaSize+(1<<20))
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не понял файл")
		return
	}
	defer file.Close()
	ext := strings.ToLower(filepath.Ext(header.Filename))
	kind, ok := mediaExts[ext]
	if !ok || kind != "audio" {
		writeErr(w, http.StatusBadRequest, "такой формат не поддерживается (mp3, wav, ogg, webm, m4a)")
		return
	}
	data, err := io.ReadAll(file)
	if err != nil || len(data) == 0 {
		writeErr(w, http.StatusBadRequest, "не смог прочитать файл")
		return
	}
	if len(data) > maxMediaSize {
		writeErr(w, http.StatusRequestEntityTooLarge, "файл больше 64 МБ")
		return
	}
	name, err := randHex(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить файл")
		return
	}
	name += ext
	if err := s.saveUpload(r.Context(), "media", name, data); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить файл")
		return
	}
	orig := filepath.Base(header.Filename)
	if _, err := s.db.CreateMedia(r.Context(), "audio", "media/"+name, orig, int64(len(data))); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось записать в базу")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"url": "/media/" + name})
}

// studentAddComment — ученик оставляет комментарий (текст или голос) к полю задания.
func (s *Server) studentAddComment(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		BlockID      int64  `json:"blockId"`
		TargetID     string `json:"targetId"`
		Body         string `json:"body"`
		AudioURL     string `json:"audioUrl"`
		AudioSeconds int    `json:"audioSeconds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.TargetID = strings.TrimSpace(req.TargetID)
	req.Body = strings.TrimSpace(req.Body)
	if req.BlockID <= 0 || req.TargetID == "" {
		writeErr(w, http.StatusBadRequest, "не выбран элемент")
		return
	}
	if req.Body == "" && req.AudioURL == "" {
		writeErr(w, http.StatusBadRequest, "пустой комментарий")
		return
	}
	if len([]rune(req.Body)) > 2000 {
		writeErr(w, http.StatusBadRequest, "слишком длинный комментарий")
		return
	}
	cls, err := s.db.ClassByID(r.Context(), id)
	if err != nil || cls == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	comment, err := s.db.AddStudentComment(r.Context(), id, st.ID, req.BlockID, req.TargetID, req.Body, req.AudioURL, req.AudioSeconds, cls.TeacherID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить комментарий")
		return
	}
	s.classHub.broadcast(id, map[string]any{"type": "comment", "blockId": req.BlockID})
	writeJSON(w, http.StatusCreated, comment)
}

func (s *Server) studentClassEvents(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	s.serveSSE(w, r, fmt.Sprintf("class:%d", id))
}

// studentEnterClass — ученик открыл комнату класса: помечаем «в классе» и сообщаем учителю.
func (s *Server) studentEnterClass(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id класса")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	_ = s.db.EnterRoomClient(r.Context(), id, "student", st.ID, roomClientID(r))
	s.classHub.broadcast(id, map[string]any{"type": "presence", "studentId": st.ID, "inRoom": true})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// roomClientID — идентификатор вкладки/устройства, присланный клиентом.
func roomClientID(r *http.Request) string {
	id := strings.TrimSpace(r.URL.Query().Get("client"))
	if id == "" {
		id = strings.TrimSpace(r.Header.Get("X-Room-Client"))
	}
	if len(id) > 64 {
		id = id[:64]
	}
	return id
}

// teacherEnterRoom — учитель открыл комнату: ученики видят его аватар.
func (s *Server) teacherEnterRoom(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id класса")
		return
	}
	if c, err := s.db.GetClass(r.Context(), tid, id); err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	client := roomClientID(r)
	_ = s.db.EnterRoomClient(r.Context(), id, "teacher", tid, client)
	s.classHub.broadcast(id, map[string]any{"type": "presence", "teacher": true, "inRoom": true})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// teacherLeaveRoom — учитель вышел из комнаты.
func (s *Server) teacherLeaveRoom(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id класса")
		return
	}
	client := roomClientID(r)
	_ = s.db.LeaveRoomClient(r.Context(), id, "teacher", tid, client)
	inRoom := s.db.TeacherInRoom(r.Context(), id)
	s.classHub.broadcast(id, map[string]any{"type": "presence", "teacher": true, "inRoom": inRoom})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) studentLeaveClass(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	_ = s.db.LeaveRoomClient(r.Context(), id, "student", st.ID, roomClientID(r))
	s.classHub.broadcast(id, map[string]any{"type": "presence", "studentId": st.ID, "inRoom": s.db.StudentInRoom(r.Context(), id, st.ID)})
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) listClassHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	list, err := s.db.ListClassHomework(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить ДЗ")
		return
	}
	if list == nil {
		list = []store.ClassHomework{}
	}
	writeJSON(w, http.StatusOK, list)
}

// reorderClassHomework — ручной порядок карточек ДЗ (перетаскивание в комнате).
func (s *Server) reorderClassHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой класс")
		return
	}
	if c, err := s.db.GetClass(r.Context(), tid, classID); err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		IDs []int64 `json:"ids"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.IDs) == 0 || len(req.IDs) > 1000 {
		writeErr(w, http.StatusBadRequest, "кривой список ДЗ")
		return
	}
	if err := s.db.ReorderClassHomework(r.Context(), classID, req.IDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить порядок")
		return
	}
	s.classHub.broadcast(classID, map[string]any{"type": "homework"})
	list, _ := s.db.ListClassHomework(r.Context(), classID)
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) setClassHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	studentID, ok2 := pathID(r, "studentId")
	if !ok || !ok2 {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, classID)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	students, err := s.db.ClassStudents(r.Context(), classID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось проверить ученика")
		return
	}
	found := false
	for _, st := range students {
		if st.StudentID == studentID {
			found = true
			break
		}
	}
	if !found {
		writeErr(w, http.StatusBadRequest, "ученик не из этого класса")
		return
	}
	var req struct {
		LessonID int64   `json:"lessonId"`
		BlockIDs []int64 `json:"blockIds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LessonID <= 0 {
		writeErr(w, http.StatusBadRequest, "не выбран урок")
		return
	}
	for _, bid := range req.BlockIDs {
		b, err := s.db.BlockByID(r.Context(), bid)
		if err != nil || b == nil || b.LessonID != req.LessonID {
			writeErr(w, http.StatusBadRequest, "упражнение не из этого урока")
			return
		}
	}
	if err := s.db.SetClassHomework(r.Context(), classID, studentID, req.LessonID, req.BlockIDs); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить ДЗ")
		return
	}
	s.hub.Publish(fmt.Sprintf("student:%d", studentID), notify.Event{Kind: "homework"})
	s.hub.Publish(fmt.Sprintf("class:%d", classID), notify.Event{Kind: "homework"})
	s.classHub.broadcast(classID, map[string]any{"type": "homework"})
	list, _ := s.db.ListClassHomework(r.Context(), classID)
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) assignClassHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		LessonID   int64   `json:"lessonId"`
		BlockIDs   []int64 `json:"blockIds"`
		StudentIDs []int64 `json:"studentIds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.LessonID <= 0 || len(req.BlockIDs) == 0 {
		writeErr(w, http.StatusBadRequest, "выберите урок и упражнения")
		return
	}
	for _, bid := range req.BlockIDs {
		b, err := s.db.BlockByID(r.Context(), bid)
		if err != nil || b == nil || b.LessonID != req.LessonID {
			writeErr(w, http.StatusBadRequest, "упражнение не из этого урока")
			return
		}
	}
	list, err := s.db.AssignClassHomework(r.Context(), id, req.LessonID, req.BlockIDs, req.StudentIDs)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	for _, h := range list {
		if h.Status == "assigned" {
			s.hub.Publish(fmt.Sprintf("student:%d", h.StudentID), notify.Event{Kind: "homework"})
		}
	}
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "homework"})
	s.classHub.broadcast(id, map[string]any{"type": "homework"})
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) reviewClassHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	homeworkID, ok2 := pathID(r, "homeworkId")
	if !ok || !ok2 {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, classID)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		Status string `json:"status"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	ok2, err = s.db.ReviewClassHomework(r.Context(), classID, homeworkID, req.Status)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if !ok2 {
		writeErr(w, http.StatusNotFound, "работа не найдена или уже проверена")
		return
	}
	list, _ := s.db.ListClassHomework(r.Context(), classID)
	for _, h := range list {
		if h.ID == homeworkID {
			s.hub.Publish(fmt.Sprintf("student:%d", h.StudentID), notify.Event{Kind: "homework"})
			break
		}
	}
	s.classHub.broadcast(classID, map[string]any{"type": "homework"})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) classChat(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	list, err := s.db.ListClassChat(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить чат")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) sendClassChat(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		Body string `json:"body"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Body = strings.TrimSpace(req.Body)
	if req.Body == "" || len([]rune(req.Body)) > 2000 {
		writeErr(w, http.StatusBadRequest, "сообщение: от 1 до 2000 символов")
		return
	}
	m, err := s.db.AddClassChat(r.Context(), id, "teacher", nil, "Учитель", req.Body)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить")
		return
	}
	s.classHub.broadcast(id, map[string]any{"type": "chat", "message": m})
	writeJSON(w, http.StatusCreated, m)
}

func (s *Server) studentClassChat(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	list, err := s.db.ListClassChat(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить чат")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) studentSendClassChat(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		Body string `json:"body"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Body = strings.TrimSpace(req.Body)
	if req.Body == "" || len([]rune(req.Body)) > 2000 {
		writeErr(w, http.StatusBadRequest, "сообщение: от 1 до 2000 символов")
		return
	}
	m, err := s.db.AddClassChat(r.Context(), id, "student", &st.ID, st.Name, req.Body)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить")
		return
	}
	s.classHub.broadcast(id, map[string]any{"type": "chat", "message": m})
	writeJSON(w, http.StatusCreated, m)
}

func (s *Server) classStats(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	stats, err := s.db.ClassStats(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось собрать статистику")
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (s *Server) studentClassHomework(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	list, err := s.db.StudentClassHomework(r.Context(), id, st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить ДЗ")
		return
	}
	if list == nil {
		list = []store.ClassHomework{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) submitClassHomework(w http.ResponseWriter, r *http.Request) {
	var body struct {
		HomeworkID int64 `json:"homeworkId"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.HomeworkID <= 0 {
		writeErr(w, http.StatusBadRequest, "не указана домашняя работа")
		return
	}
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), id, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	ok2, err := s.db.SubmitClassHomework(r.Context(), id, st.ID, body.HomeworkID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить")
		return
	}
	if !ok2 {
		writeErr(w, http.StatusConflict, "нет работы для отправки")
		return
	}
	// уведомление учителю в колокольчик: «Домашнее задание на проверке»
	if tid, terr := s.db.ClassTeacherID(r.Context(), id); terr == nil && tid > 0 {
		className := ""
		if c, cerr := s.db.ClassByID(r.Context(), id); cerr == nil && c != nil {
			className = c.Name
		}
		link := fmt.Sprintf("/t/classes/%d/homework", id)
		if list, lerr := s.db.StudentClassHomework(r.Context(), id, st.ID); lerr == nil {
			for _, h := range list {
				if h.Status == "submitted" {
					link = fmt.Sprintf("/t/classes/%d/homework/%d", id, h.ID)
					break
				}
			}
		}
		_ = s.db.InsertNotification(r.Context(), tid, "homework",
			"Домашнее задание на проверке",
			fmt.Sprintf("Ученик %s выполнил домашнее задание в классе «%s» и ожидает проверки", st.Name, className),
			link)
	}
	s.hub.Publish("teacher", notify.Event{Kind: "review"})
	s.hub.Publish("teacher", notify.Event{Kind: "homework"})
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "homework"})
	s.classHub.broadcast(id, map[string]any{"type": "homework", "status": "submitted"})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) addClassComment(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, id)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	var req struct {
		StudentID    int64  `json:"studentId"`
		BlockID      int64  `json:"blockId"`
		TargetID     string `json:"targetId"`
		Body         string `json:"body"`
		AudioURL     string `json:"audioUrl"`
		AudioSeconds int    `json:"audioSeconds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Body = strings.TrimSpace(req.Body)
	// голосовой комментарий может быть без текста — достаточно записи
	if req.StudentID <= 0 || req.BlockID <= 0 || (req.Body == "" && req.AudioURL == "") || len([]rune(req.Body)) > 2000 {
		writeErr(w, http.StatusBadRequest, "комментарий: ученик, блок и текст или голос обязательны")
		return
	}
	comment, err := s.db.AddClassComment(r.Context(), id, req.StudentID, req.BlockID, strings.TrimSpace(req.TargetID), req.Body, req.AudioURL, req.AudioSeconds, tid)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить комментарий")
		return
	}
	s.hub.Publish(fmt.Sprintf("class:%d", id), notify.Event{Kind: "comment"})
	s.classHub.broadcast(id, map[string]any{"type": "comment"})
	writeJSON(w, http.StatusCreated, comment)
}

func (s *Server) finishClassLesson(w http.ResponseWriter, r *http.Request) {
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	lessonID, ok := pathID(r, "lessonId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id урока")
		return
	}
	var req struct {
		Rating int `json:"rating"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Rating < 1 || req.Rating > 3 {
		writeErr(w, http.StatusBadRequest, "поставьте оценку")
		return
	}
	f, err := s.db.FinishClassLesson(r.Context(), classID, lessonID, req.Rating)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось завершить урок")
		return
	}
	s.classHub.broadcast(classID, map[string]any{
		"type": "lesson-finished", "lessonId": lessonID, "rating": f.Rating, "finishedAt": f.FinishedAt,
	})
	writeJSON(w, http.StatusOK, f)
}

func (s *Server) classLessonFinish(w http.ResponseWriter, r *http.Request) {
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	lessonID, ok := pathID(r, "lessonId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id урока")
		return
	}
	f, err := s.db.GetClassLessonFinish(r.Context(), classID, lessonID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить завершение")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"finish": f})
}

func (s *Server) studentClassLessonFinish(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	classID, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	lessonID, ok := pathID(r, "lessonId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id урока")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), classID, st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	f, err := s.db.GetClassLessonFinish(r.Context(), classID, lessonID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить завершение")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"finish": f})
}

func (s *Server) unfinishClassLesson(w http.ResponseWriter, r *http.Request) {
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	lessonID, ok := pathID(r, "lessonId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id урока")
		return
	}
	if err := s.db.DeleteClassLessonFinish(r.Context(), classID, lessonID); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отменить завершение")
		return
	}
	s.classHub.broadcast(classID, map[string]any{"type": "lesson-unfinished", "lessonId": lessonID})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) deleteClassHomework(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	homeworkID, ok2 := pathID(r, "homeworkId")
	if !ok || !ok2 {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	c, err := s.db.GetClass(r.Context(), tid, classID)
	if err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	studentID, err := s.db.DeleteClassHomework(r.Context(), classID, homeworkID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить домашнюю работу")
		return
	}
	s.classHub.broadcast(classID, map[string]any{"type": "homework"})
	if studentID > 0 {
		s.hub.Publish(fmt.Sprintf("student:%d", studentID), notify.Event{Kind: "homework"})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) classHomeworkDrafts(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	studentID := int64(0)
	fmt.Sscan(r.URL.Query().Get("studentId"), &studentID)
	if !ok || studentID <= 0 {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if c, err := s.db.GetClass(r.Context(), tid, classID); err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	list, err := s.db.ListHomeworkDrafts(r.Context(), classID, studentID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить черновики")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) saveClassHomeworkDraft(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	classID, ok := pathID(r, "id")
	blockID, ok2 := pathID(r, "blockId")
	var body struct {
		StudentID int64           `json:"studentId"`
		Answer    json.RawMessage `json:"answer"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if !ok || !ok2 || body.StudentID <= 0 || blockID <= 0 {
		writeErr(w, http.StatusBadRequest, "кривые данные")
		return
	}
	if c, err := s.db.GetClass(r.Context(), tid, classID); err != nil || c == nil {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	if err := s.db.SaveHomeworkDraft(r.Context(), classID, body.StudentID, blockID, body.Answer, "teacher"); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить черновик")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) studentHomeworkDrafts(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	classID, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), classID, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	list, err := s.db.ListHomeworkDrafts(r.Context(), classID, st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить черновики")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) saveStudentHomeworkDraft(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	classID, ok := pathID(r, "classId")
	blockID, ok2 := pathID(r, "blockId")
	var body struct {
		Answer json.RawMessage `json:"answer"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if !ok || !ok2 || blockID <= 0 {
		writeErr(w, http.StatusBadRequest, "кривые данные")
		return
	}
	member, err := s.db.IsClassMember(r.Context(), classID, st.ID)
	if err != nil || !member {
		writeErr(w, http.StatusNotFound, "класс не найден")
		return
	}
	if err := s.db.SaveHomeworkDraft(r.Context(), classID, st.ID, blockID, body.Answer, "student"); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить черновик")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// setClassHomeworkTimer — учитель включает/меняет/отменяет таймер на домашнюю работу.
func (s *Server) setClassHomeworkTimer(w http.ResponseWriter, r *http.Request) {
	classID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой класс")
		return
	}
	homeworkID, ok := pathID(r, "homeworkId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривая домашка")
		return
	}
	var req struct {
		Seconds int `json:"seconds"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Seconds < 0 {
		req.Seconds = 0
	}
	if req.Seconds > 24*3600 {
		writeErr(w, http.StatusBadRequest, "слишком длинный таймер")
		return
	}
	if err := s.db.SetClassHomeworkTimer(r.Context(), classID, homeworkID, req.Seconds); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить таймер")
		return
	}
	s.classHub.broadcast(classID, map[string]any{"type": "homework"})
	writeJSON(w, http.StatusOK, map[string]any{"seconds": req.Seconds})
}
