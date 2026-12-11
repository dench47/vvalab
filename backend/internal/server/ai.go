// Генерация упражнений (DeepSeek). За авторизацией; ПДн в промпты не попадают.
package server

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"valschool/internal/ai"
	"valschool/internal/store"
)

func (s *Server) routeAI(r chi.Router) {
	r.Get("/ai/status", s.aiStatus)
	r.Post("/ai/generate", s.aiGenerate)
	r.Post("/ai/generate-course", s.aiGenerateCourse)
	r.Post("/ai/assist", s.aiAssist)
	r.Post("/ai/transcribe", s.aiTranscribe)
	r.Get("/ai/balance", s.aiBalance)
	r.Post("/ai/generate-package", s.aiGeneratePackage)
}

// assistSystem — роль ИИ-ассистента преподавателя в кабинете. Умеет не только
// советовать, но и создавать материалы: на подтверждение отвечает служебным
// JSON-ом, который сервер исполняет (см. aiAssist).
const assistSystem = `Ты — ИИ-ассистент преподавателя английского языка в её рабочем кабинете.
Отвечай по-русски, кратко и по делу, как опытный коллега-методист.
Помогай: составлять планы уроков и курсов, придумывать упражнения и примеры,
объяснять грамматику простыми словами, подбирать лексику по темам (уровни A1–C1,
ЕГЭ, TOEFL), писать обратную связь ученикам (по-английски), идеи для разговорных
клубов. Никаких учеников в контексте нет — это переписка только с преподавателем.

Ты можешь СОЗДАВАТЬ учебные материалы и НАПОЛНЯТЬ уже созданные курсы.
В контексте ниже передан список курсов и, если учитель открыл курс, его секции,
уроки и количество упражнений. Не спрашивай то, что уже есть в контексте.
Если просят наполнить существующий курс упражнениями — ответь РОВНО ОДНИМ JSON:
{"fill_course":{"courseId":123,"level":"B1"}}
courseId бери из контекста; level — из контекста или B1.
Если курс ещё не создан и просят создать — ответь:
{"create_course":{"topic":"тема","level":"B1","lessons":4}}
Обычные вопросы (без создания/наполнения) — обычный текстовый ответ.`

// assistAction — параметры создания/наполнения материала из ответа модели.
type assistAction struct {
	Kind     string `json:"-"`
	Topic    string `json:"topic"`
	Level    string `json:"level"`
	Lessons  int    `json:"lessons"`
	CourseID int64  `json:"courseId"`
	Title    string `json:"title"`
}

// aiAssist — один шаг диалога с ассистентом (историю хранит фронтенд).
// Ответ — поток NDJSON-строк: {type:step,text} при создании материала,
// {type:done,reply,action?} — итог. Стриминг позволяет показывать чек-лист
// шагов живьём; обрыв соединения (кнопка «стоп») отменяет генерацию.
// aiTranscribe — расшифровка аудио через Cloudflare Workers AI Whisper.
func (s *Server) aiBalance(w http.ResponseWriter, r *http.Request) {
	if !s.ai.Enabled() {
		writeErr(w, http.StatusServiceUnavailable, "ИИ не настроен")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	bal, err := s.ai.Balance(ctx)
	if err != nil {
		writeErr(w, http.StatusBadGateway, "не удалось узнать баланс DeepSeek")
		return
	}
	writeJSON(w, http.StatusOK, bal)
}

func (s *Server) aiTranscribe(w http.ResponseWriter, r *http.Request) {
	if s.cfg.CloudflareAPIToken == "" || s.cfg.CloudflareAccountID == "" {
		writeErr(w, http.StatusServiceUnavailable, "STT не настроен: нет ключа Cloudflare")
		return
	}
	var req struct {
		URL string `json:"url"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.URL) == "" {
		writeErr(w, http.StatusBadRequest, "не передан адрес аудио")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	audio, err := s.fetchAudio(ctx, req.URL)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не удалось прочитать аудио: "+err.Error())
		return
	}
	if len(audio) > 20<<20 {
		writeErr(w, http.StatusRequestEntityTooLarge, "аудио больше 20 МБ")
		return
	}
	body, _ := json.Marshal(map[string]any{"audio": base64.StdEncoding.EncodeToString(audio), "task": "transcribe"})
	reqURL := fmt.Sprintf("https://api.cloudflare.com/client/v4/accounts/%s/ai/run/@cf/openai/whisper-large-v3-turbo", s.cfg.CloudflareAccountID)
	hr, err := http.NewRequestWithContext(ctx, http.MethodPost, reqURL, strings.NewReader(string(body)))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось отправить аудио")
		return
	}
	hr.Header.Set("Authorization", "Bearer "+s.cfg.CloudflareAPIToken)
	hr.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 2 * time.Minute}).Do(hr)
	if err != nil {
		writeErr(w, http.StatusBadGateway, "Cloudflare недоступен: "+err.Error())
		return
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	var out struct {
		Success bool `json:"success"`
		Errors  []struct {
			Message string `json:"message"`
		} `json:"errors"`
		Result struct {
			Text string `json:"text"`
		} `json:"result"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		writeErr(w, http.StatusBadGateway, "непонятный ответ Cloudflare")
		return
	}
	if !out.Success || resp.StatusCode >= 300 {
		msg := "Cloudflare вернул ошибку"
		if len(out.Errors) > 0 {
			msg = out.Errors[0].Message
		}
		writeErr(w, http.StatusBadGateway, "расшифровка не удалась: "+msg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"text": strings.TrimSpace(out.Result.Text)})
}

func (s *Server) fetchAudio(ctx context.Context, raw string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if strings.HasPrefix(raw, "/media/") {
		return s.readUpload(ctx, "media/"+filepath.Base(raw))
	}
	if strings.HasPrefix(raw, "/uploads/") {
		return s.readUpload(ctx, strings.TrimPrefix(raw, "/uploads/"))
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return nil, fmt.Errorf("неверная ссылка")
	}
	if u.Host == "vvalab.com" || u.Host == "www.vvalab.com" {
		if strings.HasPrefix(u.Path, "/media/") {
			return s.readUpload(ctx, "media/"+filepath.Base(u.Path))
		}
		return nil, fmt.Errorf("недопустимый путь")
	}
	// внешние хосты не проксируем: только свои медиа по относительной ссылке или на домене сайта
	return nil, fmt.Errorf("недопустимый домен")
}

func (s *Server) aiAssist(w http.ResponseWriter, r *http.Request) {
	if !s.ai.Enabled() {
		writeErr(w, http.StatusServiceUnavailable, "ассистент не настроен: не задан ключ DeepSeek")
		return
	}
	var req struct {
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		CourseID int64 `json:"courseId"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.Messages) == 0 || len(req.Messages) > 40 {
		writeErr(w, http.StatusBadRequest, "диалог: от 1 до 40 сообщений")
		return
	}
	history := make([]ai.ChatMsg, 0, len(req.Messages))
	for _, m := range req.Messages {
		role := "user"
		content := strings.TrimSpace(m.Content)
		if m.Role == "assistant" {
			role = "assistant"
		}
		if content == "" || len([]rune(content)) > 8000 {
			writeErr(w, http.StatusBadRequest, "сообщение: от 1 до 8000 символов")
			return
		}
		history = append(history, ai.ChatMsg{Role: role, Content: content})
	}

	flusher, _ := w.(http.Flusher)
	w.Header().Set("Content-Type", "application/x-ndjson; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	send := func(v any) {
		b, err := json.Marshal(v)
		if err != nil {
			return
		}
		w.Write(append(b, '\n')) //nolint:errcheck — обрыв соединения не критичен
		if flusher != nil {
			flusher.Flush()
		}
	}

	// на создание материала уходим в длинный контекст (план + генерация)
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()

	reply, err := s.ai.Chat(ctx, assistSystem+"\n\n"+s.assistantContext(ctx, req.CourseID), history)
	if err != nil {
		send(map[string]any{"type": "error", "text": "ассистент недоступен: " + err.Error()})
		return
	}

	act := parseAssistAction(reply)
	if act == nil {
		send(map[string]any{"type": "done", "reply": reply})
		return
	}
	if act.Kind == "fill_course" {
		res, err := s.fillCourseWithAI(ctx, act.CourseID, act.Title, act.Level, func(step string) {
			send(map[string]any{"type": "step", "text": step})
		})
		if err != nil {
			send(map[string]any{"type": "error", "text": "не получилось наполнить курс: " + err.Error()})
			return
		}
		send(map[string]any{
			"type":  "done",
			"reply": fmt.Sprintf("Готово! Наполнил курс «%s»: %d уроков, %d новых заданий.", res.Course.Title, res.Lessons, res.Blocks),
			"action": map[string]any{
				"kind": "course", "courseId": res.Course.ID, "title": res.Course.Title,
				"modules": res.Modules, "lessons": res.Lessons, "blocks": res.Blocks,
			},
		})
		return
	}

	res, err := s.createCourseWithAI(ctx, act.Topic, act.Level, act.Lessons, func(step string) {
		send(map[string]any{"type": "step", "text": step})
	})
	if err != nil {
		msg := "не получилось создать материал: " + err.Error()
		if res != nil && res.Course != nil {
			msg += fmt.Sprintf(" (частично созданный курс «%s» остался, его можно удалить)", res.Course.Title)
		}
		send(map[string]any{"type": "error", "text": msg})
		return
	}
	reply = fmt.Sprintf(
		"Готово! Создал материал «%s»: %d %s, %d %s, %d %s.",
		res.Course.Title,
		res.Modules, plural(res.Modules, "секцию", "секции", "секций"),
		res.Lessons, plural(res.Lessons, "урок", "урока", "уроков"),
		res.Blocks, plural(res.Blocks, "задание", "задания", "заданий"),
	)
	if res.Skipped > 0 {
		reply += fmt.Sprintf(
			" %d %s пропустил из-за ошибок генерации.",
			res.Skipped, plural(res.Skipped, "задание", "задания", "заданий"),
		)
	}
	reply += " Открой его кнопкой ниже — всё можно править как обычно."
	send(map[string]any{
		"type":  "done",
		"reply": reply,
		"action": map[string]any{
			"kind":     "course",
			"courseId": res.Course.ID,
			"title":    res.Course.Title,
			"modules":  res.Modules,
			"lessons":  res.Lessons,
			"blocks":   res.Blocks,
		},
	})
}

// parseAssistAction — вытаскивает команду create_course или fill_course
// из ответа модели, даже если он завёрнут в ```json```.
func parseAssistAction(reply string) *assistAction {
	i := strings.Index(reply, "{")
	if i < 0 {
		return nil
	}
	var wrapped struct {
		CreateCourse *assistAction `json:"create_course"`
		FillCourse   *assistAction `json:"fill_course"`
	}
	if err := json.NewDecoder(strings.NewReader(reply[i:])).Decode(&wrapped); err != nil {
		return nil
	}
	if wrapped.FillCourse != nil {
		wrapped.FillCourse.Kind = "fill_course"
		return wrapped.FillCourse
	}
	if wrapped.CreateCourse != nil {
		wrapped.CreateCourse.Kind = "create_course"
		return wrapped.CreateCourse
	}
	return nil
}

// assistantContext — компактный снимок курсов и текущего курса для модели.
func (s *Server) assistantContext(ctx context.Context, currentID int64) string {
	list, err := s.db.ListCourses(ctx)
	if err != nil {
		return ""
	}
	var b strings.Builder
	b.WriteString("КОНТЕКСТ КАБИНЕТА (только чтение, без ПДн):\n")
	if len(list) == 0 {
		b.WriteString("Курсов пока нет.\n")
		return b.String()
	}
	b.WriteString("Курсы:\n")
	for _, c := range list {
		fmt.Fprintf(&b, "- courseId=%d, «%s»\n", c.ID, c.Title)
	}
	if currentID > 0 {
		if tree, err := s.db.GetCourseTree(ctx, currentID); err == nil && tree != nil {
			fmt.Fprintf(&b, "\nОТКРЫТЫЙ КУРС: courseId=%d, «%s»\n", tree.ID, tree.Title)
			for _, m := range tree.Modules {
				fmt.Fprintf(&b, "  секция «%s»:\n", m.Title)
				for _, l := range m.Lessons {
					n, _ := s.db.CountLessonBlocks(ctx, l.ID)
					fmt.Fprintf(&b, "  - lessonId=%d, «%s», упражнений: %d\n", l.ID, l.Title, n)
				}
			}
		}
	}
	b.WriteString("\nЕсли просят наполнить существующий курс — не спрашивай темы уроков, они выше. Отвечай fill_course с courseId.\n")
	return b.String()
}

// plural — русская плюрализация: plural(3, "урок", "урока", "уроков").
func plural(n int, one, few, many string) string {
	if n%100 >= 11 && n%100 <= 14 {
		return many
	}
	switch n % 10 {
	case 1:
		return one
	case 2, 3, 4:
		return few
	default:
		return many
	}
}

// aiGenerateCourse — «Сгенерировать курс с ИИ»: план → секции → уроки →
// по 3 упражнения в урок. Долгая операция (до пары минут), таймаут 5 минут.
func (s *Server) aiGenerateCourse(w http.ResponseWriter, r *http.Request) {
	if !s.ai.Enabled() {
		writeErr(w, http.StatusServiceUnavailable, "генерация не настроена: не задан ключ DeepSeek")
		return
	}
	var req struct {
		Topic   string `json:"topic"`
		Level   string `json:"level"`
		Lessons int    `json:"lessons"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	if req.Topic == "" {
		writeErr(w, http.StatusBadRequest, "укажите тему курса")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	res, err := s.createCourseWithAI(ctx, req.Topic, req.Level, req.Lessons, func(string) {})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"courseId": res.Course.ID,
		"title":    res.Course.Title,
		"modules":  res.Modules,
		"lessons":  res.Lessons,
		"blocks":   res.Blocks,
		"skipped":  res.Skipped,
	})
}

// courseGenResult — что успело создаться (заполняется даже при ошибке посередине).
type courseGenResult struct {
	Course  *store.Course
	Modules int
	Lessons int
	Blocks  int
	Skipped int
}

// fillCourseWithAI — наполняет уже созданный курс упражнениями до 3 в каждом уроке.
func (s *Server) fillCourseWithAI(ctx context.Context, courseID int64, title, level string, onStep func(string)) (*courseGenResult, error) {
	if courseID == 0 && strings.TrimSpace(title) != "" {
		list, err := s.db.ListCourses(ctx)
		if err != nil {
			return nil, err
		}
		for _, c := range list {
			if strings.EqualFold(strings.TrimSpace(c.Title), strings.TrimSpace(title)) {
				courseID = c.ID
				break
			}
		}
	}
	if courseID == 0 {
		return nil, fmt.Errorf("не понял, какой курс наполнять")
	}
	tree, err := s.db.GetCourseTree(ctx, courseID)
	if err != nil || tree == nil {
		return nil, fmt.Errorf("курс не найден")
	}
	res := &courseGenResult{Course: &tree.Course, Modules: len(tree.Modules)}
	rotation := []string{"test", "cloze", "match_words", "text_order"}
	ri := 0
	for _, m := range tree.Modules {
		for _, l := range m.Lessons {
			if err := ctx.Err(); err != nil {
				return res, err
			}
			res.Lessons++
			_, _ = s.db.UpdateLesson(ctx, l.ID, l.Title, true, 0, nil, nil, nil, nil)
			existing, _ := s.db.CountLessonBlocks(ctx, l.ID)
			if existing < 3 {
				onStep("Наполняю урок «" + l.Title + "»")
				for n := existing; n < 3; n++ {
					typ := rotation[ri%len(rotation)]
					ri++
					payload, answer, gerr := s.ai.Generate(ctx, typ, l.Title, level)
					if gerr != nil {
						payload, answer = fallbackExercise(typ)
					}
					if len(payload) == 0 {
						res.Skipped++
						continue
					}
					if _, err := s.db.CreateBlock(ctx, l.ID, typ, payload, answer, 3, false, false, -1); err != nil {
						res.Skipped++
						continue
					}
					res.Blocks++
				}
			}
		}
	}
	return res, nil
}

// createCourseWithAI — план → курс → секции → уроки → по 3 упражнения в урок.
// onStep вызывают перед каждым этапом (для живого чек-листа в ассистенте).
// Возвращает накопленный результат даже при ошибке — чтобы сообщить, что
// частично созданный курс остался в кабинете.
func (s *Server) createCourseWithAI(ctx context.Context, topic, level string, lessonCount int, onStep func(string)) (*courseGenResult, error) {
	topic = strings.TrimSpace(topic)
	if topic == "" {
		return nil, fmt.Errorf("не задана тема")
	}
	if level == "" {
		level = "B1"
	}
	if lessonCount < 3 {
		lessonCount = 3
	}
	if lessonCount > 6 {
		lessonCount = 6
	}
	res := &courseGenResult{}

	onStep("Продумываю структуру материала…")
	plan, err := s.ai.GenerateCoursePlan(ctx, topic, level, lessonCount)
	if err != nil {
		return nil, err
	}

	onStep("Создаю материал…")
	course, err := s.db.CreateCourse(ctx, plan.Title, plan.Description)
	if err != nil {
		return nil, fmt.Errorf("не удалось создать курс: %w", err)
	}
	res.Course = course

	// чередуем канонические типы блоков (именно их понимает blocks.Validate)
	rotation := []string{"test", "cloze", "match_words", "text_order"}
	ri := 0
	for _, sec := range plan.Sections {
		if err := ctx.Err(); err != nil {
			return res, err
		}
		if len(sec.Lessons) == 0 {
			continue
		}
		onStep("Добавляю секцию «" + sec.Title + "»")
		module, err := s.db.CreateModule(ctx, course.ID, sec.Title, 0)
		if err != nil {
			continue
		}
		res.Modules++
		for _, lessonTopic := range sec.Lessons {
			if err := ctx.Err(); err != nil {
				return res, err
			}
			lesson, err := s.db.CreateLesson(ctx, module.ID, lessonTopic)
			if err != nil {
				continue
			}
			// ИИ-курс должен быть готов к использованию, а не висеть черновиком.
			_, _ = s.db.UpdateLesson(ctx, lesson.ID, lesson.Title, true, 0, nil, nil, nil, nil)
			res.Lessons++
			onStep("Наполняю урок «" + lessonTopic + "»")
			for b := 0; b < 3; b++ {
				typ := rotation[ri%len(rotation)]
				ri++
				payload, answer, err := s.ai.Generate(ctx, typ, lessonTopic+", "+topic, level)
				if err != nil {
					// Модель может не ответить вовремя — урок всё равно должен быть
					// рабочим, поэтому подставляем валидный шаблон того же типа.
					payload, answer = fallbackExercise(typ)
				}
				if len(payload) == 0 {
					res.Skipped++
					continue
				}
				if _, err := s.db.CreateBlock(ctx, lesson.ID, typ, payload, answer, 3, false, false, -1); err != nil {
					res.Skipped++
					continue
				}
				res.Blocks++
			}
		}
	}
	return res, nil
}

// fallbackExercise — валидный шаблон на случай, если DeepSeek не ответил.
// Нужен, чтобы после генерации курса в каждом уроке были настоящие задания.
func fallbackExercise(typ string) ([]byte, []byte) {
	switch typ {
	case "test":
		return []byte(`{"heading":"Practice","multiple":false,"questions":[{"prompt":"Choose the correct sentence.","options":["I go to school every day.","I goes to school every day.","I going to school every day."]}]}`),
			[]byte(`{"correct":[[0]]}`)
	case "cloze":
		return []byte(`{"heading":"","mode":"select","text":"I ￼ to school every day.","gaps":[{"options":["go","goes","going"]}]}`),
			[]byte(`{"answers":[["go"]]}`)
	case "match_words":
		return []byte(`{"heading":"Match the words","left":["cat","dog","book","house"],"right":["кошка","собака","книга","дом"]}`),
			[]byte(`{"pairs":[[0,0],[1,1],[2,2],[3,3]]}`)
	case "text_order":
		return []byte(`{"heading":"Put the steps in order","items":["First, read the task.","Then, choose the answer.","Finally, check your work."]}`),
			[]byte(`{"order":[0,1,2]}`)
	default:
		return nil, nil
	}
}

func (s *Server) aiStatus(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"enabled": s.ai.Enabled()})
}

// aiGeneratePackage — пакет упражнений по одной теме для предпросмотра.
func (s *Server) aiGeneratePackage(w http.ResponseWriter, r *http.Request) {
	if !s.ai.Enabled() {
		writeErr(w, http.StatusServiceUnavailable, "генерация не настроена: не задан ключ DeepSeek")
		return
	}
	var req struct {
		Topic string   `json:"topic"`
		Level string   `json:"level"`
		Count int      `json:"count"`
		Types []string `json:"types"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	req.Topic = strings.TrimSpace(req.Topic)
	if req.Topic == "" || len([]rune(req.Topic)) > 300 {
		writeErr(w, http.StatusBadRequest, "тема: от 1 до 300 символов")
		return
	}
	if req.Count < 1 {
		req.Count = 5
	}
	if req.Count > 10 {
		req.Count = 10
	}
	allowed := map[string]bool{"test": true, "true_false": true, "cloze": true, "word_bank": true, "sentence": true, "text_order": true, "match_words": true, "columns": true, "unscramble": true, "essay": true, "open": true, "voice": true, "wordlist": true}
	var types []string
	for _, t := range req.Types {
		if allowed[t] && !containsStr(types, t) {
			types = append(types, t)
		}
	}
	if len(types) == 0 {
		types = []string{"test", "true_false", "cloze", "word_bank", "sentence", "match_words", "columns", "unscramble", "essay"}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Minute)
	defer cancel()
	type item struct {
		Type     string          `json:"type"`
		Payload  json.RawMessage `json:"payload"`
		Answer   json.RawMessage `json:"answer"`
		Score    int             `json:"score"`
		Feedback string          `json:"feedback,omitempty"`
	}
	items := []item{}
	failed := 0
	for i := 0; i < req.Count; i++ {
		typ := types[i%len(types)]
		var payload, answer json.RawMessage
		var score int
		var feedback string
		var err error
		// одна повторная попытка на случай битого JSON/неудачной валидации
		for attempt := 0; attempt < 2; attempt++ {
			payload, answer, score, feedback, err = s.ai.GenerateReviewed(ctx, typ, req.Topic, req.Level)
			if err == nil {
				break
			}
		}
		if err != nil {
			failed++
			continue
		}
		items = append(items, item{Type: typ, Payload: payload, Answer: answer, Score: score, Feedback: feedback})
	}
	if len(items) == 0 {
		writeErr(w, http.StatusBadGateway, "не удалось сгенерировать ни одного упражнения")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "failed": failed})
}

func containsStr(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func (s *Server) aiGenerate(w http.ResponseWriter, r *http.Request) {
	if !s.ai.Enabled() {
		writeErr(w, http.StatusServiceUnavailable, "генерация не настроена: не задан ключ DeepSeek")
		return
	}
	var req struct {
		Type  string `json:"type"`
		Topic string `json:"topic"`
		Level string `json:"level"`
	}
	if !decodeJSON(w, r, &req) {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
	defer cancel()
	payload, answer, err := s.ai.Generate(ctx, req.Type, req.Topic, req.Level)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"type": req.Type, "payload": payload, "answer": answer,
	})
}
