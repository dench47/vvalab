// Зона ученика /api/s/{token}/…: вход по личной ссылке, без сессий.
package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"valschool/internal/auth"
	"valschool/internal/blocks"
	"valschool/internal/check"
	"valschool/internal/notify"
	"valschool/internal/store"
)

const maxVoiceSize = 20 << 20 // 20 МБ голосовой ответ
const maxPhotoSize = 15 << 20 // 15 МБ фото письменной работы

var voiceExts = map[string]string{
	"audio/webm": ".webm", "video/webm": ".webm", // chrome/firefox: audio/webm;codecs=opus
	"audio/mp4": ".m4a", "video/mp4": ".m4a", // safari
	"audio/ogg": ".ogg", "application/ogg": ".ogg",
	"audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/x-wav": ".wav",
}

var photoExts = map[string]string{
	"image/jpeg": ".jpg", "image/pjpeg": ".jpg",
	"image/png": ".png", "image/webp": ".webp",
}

// focusOf: -1 = поле не указано (обычная отправка блока).
// autoFillWordBank — в word_bank после исчерпания попыток в поле ставится
// верное слово: попытка засчитывается как ошибка, но поле
// закрывается правильным ответом. Ключ ученику не отдаём — подстановка
// приходит с сервера уже внутри отправки.
func autoFillWordBank(block *store.Block, fields []bool, fieldAttempts []int, answer []byte) []byte {
	if block == nil || block.MaxAttempts <= 0 || len(fieldAttempts) == 0 {
		return answer
	}
	// 1.1 (слово к картинке): у каждой картинки свои попытки — после лимита
	// подставляем верные слова так же, как в 1.3.
	if block.Type == "drag_word_image" {
		return autoFillWordImage(block, fields, fieldAttempts, answer)
	}
	if block.Type != "word_bank" {
		return answer
	}
	var arr []json.RawMessage
	if json.Unmarshal(answer, &arr) != nil {
		return answer
	}
	var key struct {
		Answers [][]string `json:"answers"`
		Extras  []string   `json:"extras"`
	}
	if json.Unmarshal(block.Answer, &key) != nil {
		return answer
	}
	changed := false
	for i := range arr {
		if i < len(fields) && fields[i] {
			continue
		}
		if i >= len(fieldAttempts) || fieldAttempts[i] < block.MaxAttempts {
			continue
		}
		word := ""
		if i < len(key.Answers) {
			if len(key.Answers[i]) > 0 {
				word = key.Answers[i][0]
			}
		} else if k := i - len(key.Answers); k >= 0 && k < len(key.Extras) {
			word = key.Extras[k]
		}
		if word == "" {
			continue
		}
		raw, err := json.Marshal(word)
		if err != nil {
			continue
		}
		arr[i] = raw
		changed = true
	}
	if !changed {
		return answer
	}
	out, err := json.Marshal(arr)
	if err != nil {
		return answer
	}
	return out
}

// autoFillWordImage — после исчерпания попыток по картинке ставим её верные слова.
func autoFillWordImage(block *store.Block, fields []bool, fieldAttempts []int, answer []byte) []byte {
	var student []int
	if json.Unmarshal(answer, &student) != nil {
		return answer
	}
	var key struct {
		Map []int `json:"map"`
	}
	if json.Unmarshal(block.Answer, &key) != nil {
		return answer
	}
	if len(student) != len(key.Map) {
		student = make([]int, len(key.Map))
		for i := range student {
			student[i] = -1
		}
	}
	changed := false
	// по каждому слову: если его картинка исчерпана — ставим верную,
	// а неверные слова с этой картинки убираем (в поле остаётся только верное)
	for wi, want := range key.Map {
		if want < 0 || want >= len(fieldAttempts) {
			continue
		}
		if wi < len(fields) && fields[want] {
			continue
		}
		if fieldAttempts[want] < block.MaxAttempts {
			continue
		}
		if student[wi] != want {
			student[wi] = want
			changed = true
		}
	}
	for wi := range student {
		if wi >= len(key.Map) {
			continue
		}
		img := student[wi]
		if img < 0 || img >= len(fieldAttempts) {
			continue
		}
		if fieldAttempts[img] < block.MaxAttempts {
			continue
		}
		if wi < len(fields) && fields[img] {
			continue
		}
		if key.Map[wi] != img {
			student[wi] = -1
			changed = true
		}
	}
	if !changed {
		return answer
	}
	out, err := json.Marshal(student)
	if err != nil {
		return answer
	}
	return out
}

func focusOf(p *int) int {
	if p == nil {
		return -1
	}
	return *p
}

func (s *Server) routeStudentZone(r chi.Router) {
	r.Route("/s/{token}", func(r chi.Router) {
		r.Get("/me", s.studentMe)
		r.Patch("/profile", s.studentUpdateProfile)
		r.Post("/avatar", s.studentAvatar)
		r.Delete("/avatar", s.studentAvatarDelete)
		r.Get("/lessons/{id}", s.studentLesson)
		r.Post("/blocks/{id}/submit", s.studentSubmit)
		r.Post("/blocks/{id}/check", s.studentCheckAnswer)
		r.Post("/blocks/{id}/voice", s.studentVoice)
		r.Get("/submissions/{id}/media", s.studentSubmissionMedia)
		r.Post("/blocks/{id}/open", s.studentOpenWork)
		r.Post("/password", s.studentPassword)
		r.Get("/info", s.studentInfo)
		r.Get("/messages", s.studentMessages)
		r.Post("/messages", s.studentSendMessage)
		r.Get("/messages/unread", s.studentUnreadMessages)
		r.Get("/events", s.studentEvents)
		r.Get("/dictionary", s.studentDictionaryList)
		r.Post("/dictionary", s.studentDictionaryAdd)
		r.Patch("/dictionary/{id}", s.studentDictionaryUpdate)
		r.Delete("/dictionary/{id}", s.studentDictionaryDelete)
		r.Get("/dictionary/translate", s.dictionaryTranslate)
		r.Get("/classes", s.studentClasses)
		r.Get("/classes/{classId}/room", s.studentClassRoom)
		r.Get("/classes/{classId}/attached-lessons", s.studentAttachedLessons)
		r.Get("/classes/{classId}/events", s.studentClassEvents)
		r.Get("/classes/{classId}/ws", s.studentClassWS)
		r.Post("/classes/{classId}/comments", s.studentAddComment)
		r.Post("/class-media", s.studentUploadCommentMedia)
		r.Post("/classes/{classId}/enter", s.studentEnterClass)
		r.Post("/classes/{classId}/leave", s.studentLeaveClass)
		r.Get("/classes/{classId}/homework", s.studentClassHomework)
		r.Get("/classes/{classId}/lessons/{lessonId}/finish", s.studentClassLessonFinish)
		r.Post("/classes/{classId}/homework/submit", s.submitClassHomework)
		r.Post("/classes/{classId}/homework/{homeworkId}/start-timer", s.studentStartHomeworkTimer)
		r.Get("/classes/{classId}/block-timers", s.studentBlockTimers)
		r.Post("/classes/{classId}/blocks/{id}/start-timer", s.studentStartBlockTimer)
		r.Get("/classes/{classId}/homework/drafts", s.studentHomeworkDrafts)
		r.Put("/classes/{classId}/homework/drafts/{blockId}", s.saveStudentHomeworkDraft)
		r.Get("/classes/{classId}/chat", s.studentClassChat)
		r.Post("/classes/{classId}/chat", s.studentSendClassChat)
		r.Post("/classes/{classId}/leave", s.studentLeaveClass)
		r.Post("/presence", s.studentPresence)
		r.Post("/offline", s.studentOffline)
	})
}

// studentSubmissionMedia — ученик слушает свой голосовой ответ (после F5).
func (s *Server) studentSubmissionMedia(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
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
	if sub == nil || sub.StudentID != st.ID || sub.MediaPath == "" {
		http.NotFound(w, r)
		return
	}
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

// studentInfo — публичные контакты преподавателя для кабинета ученика.
func (s *Server) studentInfo(w http.ResponseWriter, r *http.Request) {
	if s.student(w, r) == nil {
		return
	}
	t, err := s.db.PublicTeacher(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить")
		return
	}
	writeJSON(w, http.StatusOK, t)
}

func (s *Server) studentMessages(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	list, err := s.db.ListStudentMessages(r.Context(), st.ID, "student")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить сообщения")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) studentSendMessage(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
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
	m, err := s.db.SendMessage(r.Context(), st.ID, "student", text)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить")
		return
	}
	// учителю: обновить чаты и бейдж + телеграм
	if data, jerr := json.Marshal(struct {
		StudentID int64  `json:"studentId"`
		Name      string `json:"name"`
	}{st.ID, st.Name}); jerr == nil {
		s.hub.Publish("teacher", notify.Event{Kind: "message", Data: data})
	}
	s.notifyTelegram("Сообщение от " + st.Name + ":\n" + clipText(text, 200))
	writeJSON(w, http.StatusCreated, m)
}

func clipText(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}

func (s *Server) studentUnreadMessages(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	n, err := s.db.UnreadMessagesForStudent(r.Context(), st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"count": n})
}

// student — валидный активный ученик по токену, иначе nil (ответ уже записан).
func (s *Server) student(w http.ResponseWriter, r *http.Request) *store.Student {
	token := chi.URLParam(r, "token")
	st, err := s.db.StudentByToken(r.Context(), token)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return nil
	}
	if st == nil || !st.Active {
		writeErr(w, http.StatusNotFound, "ссылка недействительна — попросите новую у преподавателя")
		return nil
	}
	return st
}

func (s *Server) studentMe(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	ov, err := s.db.StudentOverview(r.Context(), st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить курсы")
		return
	}
	ov.Name = st.Name
	ov.AvatarURL = st.AvatarURL
	ov.Email = st.Email
	ov.Phone = st.Phone
	writeJSON(w, http.StatusOK, ov)
}

func (s *Server) studentUpdateProfile(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	var req struct {
		Name  string `json:"name"`
		Email string `json:"email"`
		Phone string `json:"phone"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	email := strings.TrimSpace(req.Email)
	phone := strings.TrimSpace(req.Phone)
	if name == "" || len([]rune(name)) > 120 {
		writeErr(w, http.StatusBadRequest, "имя: от 1 до 120 символов")
		return
	}
	if len([]rune(email)) > 200 || (email != "" && !strings.Contains(email, "@")) {
		writeErr(w, http.StatusBadRequest, "проверьте email")
		return
	}
	if len([]rune(phone)) > 50 {
		writeErr(w, http.StatusBadRequest, "слишком длинный телефон")
		return
	}
	upd, err := s.db.UpdateStudentProfile(r.Context(), st.ID, name, email, phone)
	if err != nil || upd == nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить профиль")
		return
	}
	writeJSON(w, http.StatusOK, upd)
}

func (s *Server) studentAvatar(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	const maxAvatar = 8 << 20
	r.Body = http.MaxBytesReader(w, r.Body, maxAvatar+(1<<20))
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не понял файл")
		return
	}
	defer file.Close()
	ext := strings.ToLower(filepath.Ext(header.Filename))
	switch ext {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif":
	default:
		writeErr(w, http.StatusBadRequest, "аватар: jpg, png, webp или gif")
		return
	}
	data, err := io.ReadAll(file)
	if err != nil || len(data) == 0 || len(data) > maxAvatar {
		writeErr(w, http.StatusBadRequest, "не смог прочитать картинку (до 8 МБ)")
		return
	}
	if !strings.HasPrefix(http.DetectContentType(data), "image/") {
		writeErr(w, http.StatusBadRequest, "это не похоже на картинку")
		return
	}
	name, err := randHex(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить аватар")
		return
	}
	name += ext
	if err := s.saveUpload(r.Context(), "media", name, data); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить аватар")
		return
	}
	upd, err := s.db.SetStudentAvatar(r.Context(), st.ID, "/media/"+name)
	if err != nil || upd == nil {
		writeErr(w, http.StatusInternalServerError, "не удалось обновить профиль")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"avatarUrl": upd.AvatarURL})
}

func (s *Server) studentAvatarDelete(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	upd, err := s.db.SetStudentAvatar(r.Context(), st.ID, "")
	if err != nil || upd == nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить аватар")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) studentLesson(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	allowed, err := s.db.CanOpenLesson(r.Context(), st.ID, id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if !allowed {
		writeErr(w, http.StatusNotFound, "урок недоступен")
		return
	}
	lesson, list, subs, err := s.db.StudentLesson(r.Context(), st.ID, id)
	if err != nil || lesson == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	// заметки преподавателя (type=note) ученику не отдаём
	visible := list[:0]
	for _, b := range list {
		if b.Type != "note" {
			visible = append(visible, b)
		}
	}
	list = visible
	// первое открытие урока запускает таймер (если лимит задан)
	startedAt, err := s.db.TouchLessonStart(r.Context(), st.ID, id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if list == nil {
		list = []store.Block{}
	}
	if subs == nil {
		subs = []store.Submission{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"lesson": lesson, "blocks": list, "submissions": subs, "startedAt": startedAt,
	})
}

// lessonExpired — вышел ли лимит времени урока у этого ученика.
func (s *Server) lessonExpired(w http.ResponseWriter, r *http.Request, st *store.Student, lessonID int64) bool {
	expired, err := s.db.LessonTimeExpired(r.Context(), st.ID, lessonID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return true
	}
	if expired {
		writeErr(w, http.StatusConflict, "время на урок вышло — ответы больше не принимаются")
		return true
	}
	return false
}

// studentSubmit — приём ответа на задание: автопроверка или очередь учителю.
// studentCheckAnswer — проверка частичного ответа (колонки/пары/порядок) без записи попытки.
func (s *Server) studentCheckAnswer(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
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
	block, err := s.db.BlockByID(r.Context(), blockID)
	if err != nil || block == nil || block.Hidden {
		writeErr(w, http.StatusNotFound, "задание не найдено")
		return
	}
	if !s.canAccessStudentBlock(r.Context(), st.ID, block.LessonID, blockID) {
		writeErr(w, http.StatusNotFound, "задание недоступно")
		return
	}
	if !blocks.AutoCheckable(block.Type) {
		writeErr(w, http.StatusBadRequest, "этот тип не проверяется автоматически")
		return
	}
	res, err := check.Answer(block.Type, req.Answer, block.Answer, block.Payload)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	resp := map[string]any{"ok": res.OK, "fields": res.Fields}
	if block.Type == "columns" && req.Index != nil && *req.Index >= 0 && *req.Index < len(res.Fields) && !res.Fields[*req.Index] {
		var ans struct {
			Columns []int `json:"columns"`
		}
		if json.Unmarshal(block.Answer, &ans) == nil && *req.Index < len(ans.Columns) {
			resp["correctColumn"] = ans.Columns[*req.Index]
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) canAccessStudentBlock(ctx context.Context, studentID, lessonID, blockID int64) bool {
	if ok, _ := s.db.CanOpenLesson(ctx, studentID, lessonID); ok {
		return true
	}
	if ok, _ := s.db.HomeworkHasBlock(ctx, studentID, blockID); ok {
		return true
	}
	return false
}

func (s *Server) studentSubmit(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	blockID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	var req struct {
		Answer json.RawMessage `json:"answer"`
		Focus  *int            `json:"focus"` // индекс поля, выбранного вручную (0 = первый)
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
	if block.Hidden {
		writeErr(w, http.StatusNotFound, "задание недоступно")
		return
	}
	if !s.canAccessStudentBlock(r.Context(), st.ID, block.LessonID, blockID) {
		writeErr(w, http.StatusNotFound, "задание недоступно")
		return
	}
	if s.lessonExpired(w, r, st, block.LessonID) {
		return
	}

	status := "pending"
	var result *check.Result
	switch {
	case blocks.AutoCheckable(block.Type):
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
	case block.Type == "open":
		// ждёт проверки учителем
	case block.Type == "voice" || block.Type == "repeat":
		writeErr(w, http.StatusBadRequest, "это голосовое задание — запишите ответ голосом")
		return
	default:
		writeErr(w, http.StatusBadRequest, "это не задание с ответом")
		return
	}

	var fieldsJSON []byte
	if result != nil && len(result.Fields) > 0 {
		fieldsJSON, _ = json.Marshal(result.Fields)
	}
	sub, fieldAttempts, err := s.db.InsertSubmission(r.Context(), st.ID, block.LessonID, blockID, req.Answer, fieldsJSON, "", status, block.MaxAttempts, false, focusOf(req.Focus), block.Type)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить ответ")
		return
	}
	if sub == nil {
		writeErr(w, http.StatusConflict, "попытки закончились — попросите преподавателя сбросить задание")
		return
	}
	// word_bank: на последней попытке в поле ставим верное слово
	if result != nil {
		if fixed := autoFillWordBank(block, result.Fields, fieldAttempts, req.Answer); string(fixed) != string(req.Answer) {
			if err := s.db.UpdateSubmissionAnswer(r.Context(), sub.ID, fixed); err == nil {
				sub.Answer = fixed
				req.Answer = fixed
			}
		}
	}
	classes, _ := s.db.StudentClasses(r.Context(), st.ID)
	for _, c := range classes {
		s.classHub.broadcast(c.ID, map[string]any{
			"type":          "submission",
			"studentId":     st.ID,
			"blockId":       blockID,
			"attempt":       sub.Attempt,
			"status":        status,
			"answer":        json.RawMessage(req.Answer),
			"fieldResults":  json.RawMessage(fieldsJSON),
			"fieldAttempts": fieldAttempts,
			"focusField":    focusOf(req.Focus),
			"at":            time.Now().UnixMilli(),
		})
	}
	if status == "pending" {
		// домашка на ручную проверку — мгновенно учителю + телеграм
		s.hub.Publish("teacher", notify.Event{Kind: "review"})
		lesson, lerr := s.db.GetLesson(r.Context(), block.LessonID)
		title := ""
		if lerr == nil && lesson != nil {
			title = lesson.Title
		}
		suffix := ""
		if title != "" {
			suffix = ": «" + title + "»"
		}
		s.notifyTelegram(st.Name + " сдал(а) задание на проверку" + suffix)
	}
	resp := map[string]any{"status": status, "submission": sub}
	// попытки по полю закончились — показываем верное значение (иначе ученик не узнает ответ)
	if block.MaxAttempts > 0 && len(fieldAttempts) > 0 {
		exhausted := false
		for _, n := range fieldAttempts {
			if n >= block.MaxAttempts {
				exhausted = true
				break
			}
		}
		if exhausted {
			resp["solution"] = json.RawMessage(block.Answer)
		}
	}
	if result != nil {
		// Правильный ответ ученику не раскрываем даже после последней попытки:
		// иначе пропадает смысл пересдачи и правила платформы.
		resp["ok"] = result.OK
		resp["fields"] = result.Fields
		// Исключение — тест: после ответа показываем верный вариант
		// (в классе это сразу видно рядом с красной отметкой неверного).
		if block.Type == "test" && len(result.Correct) > 0 {
			resp["correct"] = json.RawMessage(result.Correct)
		}
	}
	writeJSON(w, http.StatusCreated, resp)
}

// studentPassword — смена пароля учеником (старый + новый).
func (s *Server) studentPassword(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	var req struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len([]rune(req.New)) < 6 {
		writeErr(w, http.StatusBadRequest, "новый пароль: минимум 6 символов")
		return
	}
	hash, err := s.db.StudentPasswordHash(r.Context(), st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "база недоступна")
		return
	}
	if hash == "" {
		writeErr(w, http.StatusBadRequest, "у аккаунта ещё нет пароля — попросите преподавателя выдать его")
		return
	}
	ok, err := auth.VerifyPassword(req.Old, hash)
	if err != nil || !ok {
		writeErr(w, http.StatusUnauthorized, "старый пароль неверный")
		return
	}
	newHash, err := auth.HashPassword(req.New)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить пароль")
		return
	}
	if err := s.db.SetStudentPassword(r.Context(), st.ID, newHash); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить пароль")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// studentVoice — запись голоса: multipart, файл в uploads/voice/<studentID>/.
func (s *Server) studentVoice(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	blockID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	block, err := s.db.BlockByID(r.Context(), blockID)
	if err != nil || block == nil {
		writeErr(w, http.StatusNotFound, "задание не найдено")
		return
	}
	if block.Type != "voice" && block.Type != "repeat" {
		writeErr(w, http.StatusBadRequest, "это задание отвечает текстом, не голосом")
		return
	}
	if !s.canAccessStudentBlock(r.Context(), st.ID, block.LessonID, blockID) {
		writeErr(w, http.StatusNotFound, "задание недоступно")
		return
	}
	if s.lessonExpired(w, r, st, block.LessonID) {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxVoiceSize+1<<20)
	file, header, err := r.FormFile("audio")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не понял аудио")
		return
	}
	defer file.Close()

	// тип записи зависит от браузера (webm у chrome/firefox, mp4 у safari)
	ext := ""
	for ct, e := range voiceExts {
		if strings.HasPrefix(header.Header.Get("Content-Type"), ct) {
			ext = e
			break
		}
	}
	if ext == "" {
		ext = ".webm"
	}
	data, err := io.ReadAll(io.LimitReader(file, maxVoiceSize+1))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не смог прочитать аудио")
		return
	}
	if len(data) == 0 {
		writeErr(w, http.StatusBadRequest, "пустая запись")
		return
	}
	if len(data) > maxVoiceSize {
		writeErr(w, http.StatusRequestEntityTooLarge, "запись слишком большая")
		return
	}

	name, err := randHex(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	rel := "voice/" + strconv.FormatInt(st.ID, 10) + "/" + name + ext
	if err := s.saveUpload(r.Context(), filepath.Dir(rel), filepath.Base(rel), data); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}

	sub, _, err := s.db.InsertSubmission(r.Context(), st.ID, block.LessonID, blockID,
		[]byte(`{}`), nil, rel, "pending", block.MaxAttempts, false, -1, block.Type)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить ответ")
		return
	}
	if sub == nil {
		writeErr(w, http.StatusConflict, "попытки закончились — попросите преподавателя сбросить задание")
		return
	}
	classes, _ := s.db.StudentClasses(r.Context(), st.ID)
	for _, c := range classes {
		s.classHub.broadcast(c.ID, map[string]any{
			"type":      "submission",
			"studentId": st.ID,
			"blockId":   blockID,
			"attempt":   sub.Attempt,
			"status":    "pending",
			"answer":    json.RawMessage(`{}`),
			"at":        time.Now().UnixMilli(),
		})
	}
	s.hub.Publish("teacher", notify.Event{Kind: "review"})
	lesson, lerr := s.db.GetLesson(r.Context(), block.LessonID)
	title := ""
	if lerr == nil && lesson != nil {
		title = lesson.Title
	}
	suffix := ""
	if title != "" {
		suffix = ": «" + title + "»"
	}
	s.notifyTelegram(st.Name + " отправил(а) голосовое задание" + suffix)
	writeJSON(w, http.StatusCreated, map[string]any{"status": "pending", "submission": sub})
}

// studentOpenWork — письменная работа с фото: multipart (поле text опционально,
// файл photo обязателен). Фото рукописного эссе и т.п. — на проверку учителю.
func (s *Server) studentOpenWork(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	blockID, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	block, err := s.db.BlockByID(r.Context(), blockID)
	if err != nil || block == nil {
		writeErr(w, http.StatusNotFound, "задание не найдено")
		return
	}
	if block.Type != "open" {
		writeErr(w, http.StatusBadRequest, "это задание отвечает без фото")
		return
	}
	if !s.canAccessStudentBlock(r.Context(), st.ID, block.LessonID, blockID) {
		writeErr(w, http.StatusNotFound, "задание недоступно")
		return
	}
	if s.lessonExpired(w, r, st, block.LessonID) {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxPhotoSize+1<<20)
	text := strings.TrimSpace(r.FormValue("text"))
	if len([]rune(text)) > 8000 {
		writeErr(w, http.StatusBadRequest, "текст: до 8000 символов")
		return
	}
	file, header, err := r.FormFile("photo")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "прикрепите фото работы")
		return
	}
	defer file.Close()

	ext := ""
	for ct, e := range photoExts {
		if strings.HasPrefix(header.Header.Get("Content-Type"), ct) {
			ext = e
			break
		}
	}
	if ext == "" {
		writeErr(w, http.StatusBadRequest, "нужен фото-файл: jpeg, png или webp")
		return
	}
	data, err := io.ReadAll(io.LimitReader(file, maxPhotoSize+1))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не смог прочитать файл")
		return
	}
	if len(data) > maxPhotoSize {
		writeErr(w, http.StatusRequestEntityTooLarge, "фото слишком большое (до 15 МБ)")
		return
	}

	name, err := randHex(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}
	rel := "work/" + strconv.FormatInt(st.ID, 10) + "/" + name + ext
	if err := s.saveUpload(r.Context(), filepath.Dir(rel), filepath.Base(rel), data); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить")
		return
	}

	answer, _ := json.Marshal(map[string]string{"text": text})
	sub, _, err := s.db.InsertSubmission(r.Context(), st.ID, block.LessonID, blockID,
		answer, nil, rel, "pending", block.MaxAttempts, false, -1, block.Type)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить ответ")
		return
	}
	if sub == nil {
		writeErr(w, http.StatusConflict, "попытки закончились — попросите преподавателя сбросить задание")
		return
	}
	classes, _ := s.db.StudentClasses(r.Context(), st.ID)
	for _, c := range classes {
		s.classHub.broadcast(c.ID, map[string]any{
			"type":      "submission",
			"studentId": st.ID,
			"blockId":   blockID,
			"attempt":   sub.Attempt,
			"status":    "pending",
			"answer":    json.RawMessage(answer),
			"at":        time.Now().UnixMilli(),
		})
	}
	s.hub.Publish("teacher", notify.Event{Kind: "review"})
	lesson, lerr := s.db.GetLesson(r.Context(), block.LessonID)
	suffix := ""
	if lerr == nil && lesson != nil && lesson.Title != "" {
		suffix = ": «" + lesson.Title + "»"
	}
	s.notifyTelegram(st.Name + " отправил(а) работу с фото" + suffix)
	writeJSON(w, http.StatusCreated, map[string]any{"status": "pending", "submission": sub})
}

// studentStartHomeworkTimer — ученик нажал «Начать» у домашки с таймером.
func (s *Server) studentStartHomeworkTimer(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	classID, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой класс")
		return
	}
	homeworkID, ok := pathID(r, "homeworkId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривая домашка")
		return
	}
	started, err := s.db.StartClassHomeworkTimer(r.Context(), classID, st.ID, homeworkID)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "таймер не запущен")
		return
	}
	s.classHub.broadcast(classID, map[string]any{"type": "homework", "homeworkId": homeworkID, "startedAt": started})
	writeJSON(w, http.StatusOK, map[string]any{"startedAt": started})
}

// studentBlockTimers — старты таймеров упражнений у этого ученика.
func (s *Server) studentBlockTimers(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	classID, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой класс")
		return
	}
	timers, err := s.db.ListBlockTimers(r.Context(), classID, st.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить таймеры")
		return
	}
	out := make([]map[string]any, 0, len(timers))
	for blockID, started := range timers {
		out = append(out, map[string]any{"blockId": blockID, "startedAt": started})
	}
	writeJSON(w, http.StatusOK, out)
}

// studentStartBlockTimer — старт таймера на конкретное упражнение.
func (s *Server) studentStartBlockTimer(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil {
		return
	}
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	classID, ok := pathID(r, "classId")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой класс")
		return
	}
	started, err := s.db.StartBlockTimer(r.Context(), classID, st.ID, id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось запустить таймер")
		return
	}
	s.classHub.broadcast(classID, map[string]any{"type": "block-timer", "blockId": id, "studentId": st.ID, "startedAt": started})
	writeJSON(w, http.StatusOK, map[string]any{"blockId": id, "startedAt": started})
}
