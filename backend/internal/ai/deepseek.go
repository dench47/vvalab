// Генерация упражнений через DeepSeek (OpenAI-совместимый API).
// ВАЖНО (152-ФЗ): наружу уходят ТОЛЬКО тема/тип/уровень задания.
// Имена учеников, их ответы и записи в промпты не попадают никогда.
package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"valschool/internal/blocks"
)

const deepseekURL = "https://api.deepseek.com/chat/completions"
const deepseekBalanceURL = "https://api.deepseek.com/user/balance"

// BalanceInfo — остаток средств на аккаунте DeepSeek.
type BalanceInfo struct {
	Currency        string `json:"currency"`
	TotalBalance    string `json:"totalBalance"`
	GrantedBalance  string `json:"grantedBalance"`
	ToppedUpBalance string `json:"toppedUpBalance"`
}

type Balance struct {
	IsAvailable bool          `json:"isAvailable"`
	Balances    []BalanceInfo `json:"balances"`
}

// Balance — GET /user/balance. Ключ наружу не отдаётся.
func (c *Client) Balance(ctx context.Context) (*Balance, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, deepseekBalanceURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("DeepSeek balance: HTTP %d: %.200s", resp.StatusCode, string(raw))
	}
	var out struct {
		IsAvailable  bool `json:"is_available"`
		BalanceInfos []struct {
			Currency        string `json:"currency"`
			TotalBalance    string `json:"total_balance"`
			GrantedBalance  string `json:"granted_balance"`
			ToppedUpBalance string `json:"topped_up_balance"`
		} `json:"balance_infos"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("DeepSeek balance: %w", err)
	}
	b := &Balance{IsAvailable: out.IsAvailable}
	for _, x := range out.BalanceInfos {
		b.Balances = append(b.Balances, BalanceInfo{Currency: x.Currency, TotalBalance: x.TotalBalance, GrantedBalance: x.GrantedBalance, ToppedUpBalance: x.ToppedUpBalance})
	}
	return b, nil
}

type Client struct {
	apiKey string
	http   *http.Client
}

func New(apiKey string) *Client {
	return &Client{
		apiKey: apiKey,
		http:   &http.Client{Timeout: 90 * time.Second},
	}
}

// Enabled — ключ задан и фича доступна.
func (c *Client) Enabled() bool { return c != nil && c.apiKey != "" }

type chatRequest struct {
	Model          string        `json:"model"`
	Messages       []chatMessage `json:"messages"`
	Temperature    float64       `json:"temperature"`
	MaxTokens      int           `json:"max_tokens,omitempty"`
	ResponseFormat *struct {
		Type string `json:"type"`
	} `json:"response_format,omitempty"`
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// ChatMsg — реплика диалога для внешних вызовов (ассистент).
type ChatMsg = chatMessage

type chatResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
}

// schemes — формат payload/answer по типу (канон internal/blocks).
const commonRules = `Ты — старший методист-экзаменатор CEFR и автор учебных материалов для взрослых.
Составь ОДНО упражнение указанного типа строго для указанного уровня CEFR.

ГЛАВНОЕ ПРАВИЛО: уровень — это не ярлык. Если просят C2, упражнение должно быть
настоящим C2: академическая/профессиональная лексика, сложные конструкции,
инференция и нюансы. Запрещены детские темы, простые бытовые предложения,
очевидные ответы и лексика уровня A1–B1 в роли целевой.

Для уровня C2: используй редкие точные коллокации, номинализации, инверсию,
эллипсис, сложные модальные и пассивные конструкции; вопросы должны требовать
интерпретации, оценки или синтеза, а не поверхностного поиска слова.
Для C1: сложная академическая лексика и менее очевидные связи.
Для B2: уверенный взрослый текст, сложные предложения, но без избыточной архаики.
Для B1 и ниже: соответствие уровню, но темы всё равно взрослые и осмысленные.

Перед финальным ответом мысленно проверь: «Это действительно C2, а не C2 на этикетке?»
и перепиши, если содержание слишком простое.

Отвечай ТОЛЬКО валидным JSON без пояснений и без markdown-обёрток.
Тексты задания — на английском, инструкции и заголовки тоже на английском.`

var schemes = map[string]string{
	"test": `{"payload":{"heading":"","multiple":false,"questions":[{"prompt":"вопрос по-английски","options":["вариант1","вариант2","вариант3","вариант4"]}]},"answer":{"correct":[[индекс_верного]]}}
multiple=false (ровно один верный в каждом вопросе). correct — массив массивов индексов с 0, по одному на вопрос.`,
	"cloze": `{"payload":{"heading":"","mode":"select","text":"I ￼ to school every day.","gaps":[{"options":["go","went","going"]}]},"answer":{"answers":[["go"]]}}
В text ровно одна метка ￼ на каждый пропуск; gaps — столько же элементов, в каждом options 2-4 варианта; answers — массив массивов верных вариантов.`,
	"match_words": `{"payload":{"heading":"","left":["cat","dog"],"right":["кошка","собака"]},"answer":{"pairs":[[0,0],[1,1]]}}
left — английские слова, right — переводы. 4-6 пар.`,
	"text_order": `{"payload":{"heading":"","items":["правильный первый шаг","второй","третий"]},"answer":{"order":[0,1,2]}}
items в правильном порядке; order — идентичности [0..n-1]. 3-6 пунктов.`,
	"open":  `{"payload":{"question":"открытый вопрос по-английски","hint":"подсказка по-русски"},"answer":null}`,
	"voice": `{"payload":{"prompt":"что ученик должен рассказать/прочитать по-английски","maxSeconds":120},"answer":null}`,
	"word_bank": `{"payload":{"heading":"","text":"I ￼ to school.","words":["go","went","going"],"extraSlots":0},"answer":{"answers":[["go"]]}}
В text ровно одна метка ￼ на каждый пропуск; gaps — столько же элементов; words — слова банка; answers — массив массивов. answer обязателен.`,
	"unscramble": `{"payload":{"items":[{"tip":"подсказка","word":"school"}]},"answer":{"words":["school"]}}
items — слова с подсказками; words — верные слова в том же порядке.`,
	"true_false": `{"payload":{"heading":"","notStated":false,"statements":[{"text":"самодостаточное утверждение"}]},"answer":{"answers":["true"]}}
3-6 самодостаточных утверждений по теме; answers — true/false. Не ссылайся на "passage"/"text", которого нет: каждое утверждение должно быть проверяемым о теме. notStated=false.`,
	"sentence": `{"payload":{"heading":"... (1 extra word)","items":["правильный первый","второй","третий","лишнее"]},"answer":{"order":[0,1,2,3]}}
items в правильном порядке, последний пункт — лишнее слово; order — [0..n-1]. 4-8 пунктов.`,
	"columns": `{"payload":{"heading":"","columns":["категория 1","категория 2"],"words":["слово"]},"answer":{"columns":[0]}}
2-4 колонки и 4-12 слов; columns — индекс колонки для каждого слова.`,
	"essay": `{"payload":{"heading":"","prompt":"вопрос для письменного ответа по-английски","image":"","answerOnly":false},"answer":null}
Открытый письменный вопрос уровня; без ответа.`,
	"wordlist": `{"payload":{"heading":"","lang":"en","words":[{"word":"слово","translation":"перевод"}]},"answer":null}
5-10 слов по теме с переводом; answer отсутствует.`,
}

// CoursePlan — план материала для генерации целиком.
type CoursePlan struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Sections    []struct {
		Title   string   `json:"title"`
		Lessons []string `json:"lessons"`
	} `json:"sections"`
}

// GenerateCoursePlan — план курса: название, описание, секции и темы уроков.
func (c *Client) GenerateCoursePlan(ctx context.Context, topic, level string, lessonCount int) (*CoursePlan, error) {
	if lessonCount < 3 {
		lessonCount = 3
	}
	if lessonCount > 6 {
		lessonCount = 6
	}
	system := `Ты — методист онлайн-школы английского. Составь план учебного материала.
Отвечай ТОЛЬКО валидным JSON без пояснений: {"title":"название материала по-русски","description":"1-2 предложения по-русски","sections":[{"title":"название секции по-русски","lessons":["тема урока по-русски, 2-5 слов"]}]}.
Разбей уроки на 2-4 секции по темам. Темы уроков — по-русски, конкретные (грамматика/лексика/навык).`
	user := fmt.Sprintf("Тема материала: %s\nУровень учеников: %s\nСколько уроков всего: %d", topic, level, lessonCount)

	reqBody := chatRequest{
		Model: "deepseek-chat",
		Messages: []chatMessage{
			{Role: "system", Content: system},
			{Role: "user", Content: user},
		},
		Temperature: 0.8,
		ResponseFormat: &struct {
			Type string `json:"type"`
		}{Type: "json_object"},
	}
	data, err := c.call(ctx, reqBody)
	if err != nil {
		return nil, err
	}
	var plan CoursePlan
	if err := json.Unmarshal(data, &plan); err != nil {
		return nil, fmt.Errorf("DeepSeek вернул не JSON: %.120s", string(data))
	}
	if plan.Title == "" || len(plan.Sections) == 0 {
		return nil, fmt.Errorf("DeepSeek вернул пустой план")
	}
	return &plan, nil
}

// call — общий запрос к chat/completions, возвращает content-строку.
func (c *Client) call(ctx context.Context, reqBody chatRequest) ([]byte, error) {
	body, err := json.Marshal(reqBody)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, deepseekURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.apiKey)

	res, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("DeepSeek недоступен: %w", err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		msg := string(data)
		if len(msg) > 200 {
			msg = msg[:200]
		}
		return nil, fmt.Errorf("DeepSeek ответил %d: %s", res.StatusCode, msg)
	}
	var cr chatResponse
	if err := json.Unmarshal(data, &cr); err != nil || len(cr.Choices) == 0 {
		return nil, fmt.Errorf("не понял ответ DeepSeek")
	}
	content := strings.TrimSpace(cr.Choices[0].Message.Content)
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSuffix(content, "```")
	return []byte(content), nil
}

// Chat — многошаговый диалог ассистента (для ИИ-помощника учителя).
// ВАЖНО (152-ФЗ): наружу уходят только собственные тексты учителя —
// имена учеников, их ответы и записи в промпты не попадают.
func (c *Client) Chat(ctx context.Context, system string, messages []chatMessage) (string, error) {
	if len(messages) == 0 {
		return "", fmt.Errorf("пустой диалог")
	}
	// последние 20 реплик — контекст ассистента
	if len(messages) > 20 {
		messages = messages[len(messages)-20:]
	}
	data, err := c.call(ctx, chatRequest{
		Model:       "deepseek-chat",
		Messages:    append([]chatMessage{{Role: "system", Content: system}}, messages...),
		Temperature: 0.6,
	})
	if err != nil {
		return "", err
	}
	return string(data), nil
}

// Generate возвращает готовые к сохранению payload/answer для типа блока.
func levelGuide(level string) string {
	u := strings.ToUpper(level)
	switch {
	case strings.Contains(u, "C2"):
		return "C2: near-native mastery; academic/professional lexis, subtle stance, complex syntax, inference, evaluation, register and nuance. No simplistic target language."
	case strings.Contains(u, "C1"):
		return "C1: advanced; abstract/academic topics, sophisticated collocations, complex argumentation, implicit meaning."
	case strings.Contains(u, "B2"):
		return "B2: upper-intermediate; adult topics, complex sentences, less frequent vocabulary and some inference."
	case strings.Contains(u, "A1"):
		return "A1: beginner; very short simple sentences, concrete everyday adult topics, no childish content."
	case strings.Contains(u, "A2"):
		return "A2: elementary; short simple texts, familiar adult topics, basic connected sentences."
	default:
		return "B1: intermediate; clear connected adult text, some complex sentences, practical vocabulary."
	}
}

func (c *Client) Generate(ctx context.Context, blockType, topic, level string) (json.RawMessage, json.RawMessage, error) {
	payload, answer, _, _, err := c.GenerateReviewed(ctx, blockType, topic, level)
	return payload, answer, err
}

// GenerateReviewed — то же, но возвращает оценку критика (1–5) и замечание.
// Для не-C1/C2 score=0: критик не тратит токены.
func (c *Client) GenerateReviewed(ctx context.Context, blockType, topic, level string) (payload, answer json.RawMessage, score int, feedback string, err error) {
	payload, answer, err = c.generateOnce(ctx, blockType, topic, level, "")
	if err != nil {
		// большинство сбоев — модель нарушила JSON-схему; показываем ей ошибку
		// валидатора и просим исправить ответ, а не просто повторяем вслепую
		fix := "Предыдущий ответ не прошёл проверку формата блока: " + err.Error() +
			". Верни строго JSON по указанной схеме, обязательно с полями payload и answer, без markdown. Схема: " + schemes[blockType]
		if p2, a2, err2 := c.generateOnce(ctx, blockType, topic, level, fix); err2 == nil {
			payload, answer = p2, a2
		} else {
			return nil, nil, 0, "", err
		}
	}
	if !strings.Contains(strings.ToUpper(level), "C1") && !strings.Contains(strings.ToUpper(level), "C2") {
		return payload, answer, 0, "", nil
	}
	var rateErr error
	score, feedback, rateErr = c.rateExercise(ctx, blockType, level, payload, answer)
	if rateErr != nil {
		return payload, answer, 0, "", nil
	}
	if score < 4 {
		if p2, a2, err2 := c.generateOnce(ctx, blockType, topic, level, feedback); err2 == nil {
			return p2, a2, score, "перегенерировано: " + feedback, nil
		}
	}
	return payload, answer, score, feedback, nil
}

// rateExercise — строгий критик уровня C1/C2. Оценка 1–5.
func (c *Client) rateExercise(ctx context.Context, blockType, level string, payload, answer json.RawMessage) (int, string, error) {
	system := `Ты — строгий экзаменатор CEFR. Оцени упражнение по шкале 1–5:
5 — безупречно соответствует уровню; 4 — хорошо; 3 — ниже уровня; 2/1 — явно слишком просто.
Для C1/C2 смотри на лексику, сложность синтаксиса, глубину вопросов и нюансы.
Верни ТОЛЬКО JSON: {"score":4,"feedback":"что именно упростить/усложнить"}.
Если оценка меньше 4, feedback должен быть конкретной инструкцией, как переписать упражнение сложнее.`
	body, _ := json.Marshal(map[string]any{
		"type": blockType, "level": level, "payload": json.RawMessage(payload), "answer": json.RawMessage(answer),
	})
	content, err := c.Chat(ctx, system, []chatMessage{{Role: "user", Content: string(body)}})
	if err != nil {
		return 0, "", err
	}
	content = strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(content, "```json"), "```"))
	content = strings.TrimSuffix(content, "```")
	var out struct {
		Score    int    `json:"score"`
		Feedback string `json:"feedback"`
	}
	if err := json.Unmarshal([]byte(content), &out); err != nil {
		return 0, "", err
	}
	return out.Score, out.Feedback, nil
}

// completeAnswer — второй короткий запрос: по готовому payload просим только answer.
func (c *Client) completeAnswer(ctx context.Context, blockType string, payload json.RawMessage, scheme string) (json.RawMessage, error) {
	system := `Ты — методист. Дан payload готового упражнения и схема. Верни ТОЛЬКО JSON-объект {"answer": <правильный ответ по схеме>}, без markdown и пояснений.`
	user := "Тип: " + blockType + "\nСхема:\n" + scheme + "\nPayload:\n" + string(payload)
	raw, err := c.call(ctx, chatRequest{
		Model:       "deepseek-chat",
		Messages:    []chatMessage{{Role: "system", Content: system}, {Role: "user", Content: user}},
		Temperature: 0.2,
		MaxTokens:   2000,
		ResponseFormat: &struct {
			Type string `json:"type"`
		}{Type: "json_object"},
	})
	if err != nil {
		return nil, err
	}
	text := strings.TrimSpace(strings.TrimPrefix(strings.TrimPrefix(string(raw), "```json"), "```"))
	text = strings.TrimSuffix(text, "```")
	var out struct {
		Answer json.RawMessage `json:"answer"`
	}
	if err := json.Unmarshal([]byte(text), &out); err != nil {
		return nil, err
	}
	if len(out.Answer) == 0 || strings.TrimSpace(string(out.Answer)) == "null" {
		return nil, fmt.Errorf("пустой answer")
	}
	return out.Answer, nil
}

func sanitizeBlockFields(blockType string, raw json.RawMessage, isAnswer bool) json.RawMessage {
	if len(raw) == 0 || strings.TrimSpace(string(raw)) == "null" {
		return raw
	}
	var allowed map[string]bool
	if isAnswer {
		switch blockType {
		case "word_bank":
			allowed = map[string]bool{"answers": true, "extras": true}
		case "sentence", "text_order":
			allowed = map[string]bool{"order": true}
		case "true_false":
			allowed = map[string]bool{"answers": true}
		case "match_words":
			allowed = map[string]bool{"pairs": true}
		case "columns":
			allowed = map[string]bool{"columns": true}
		case "unscramble":
			allowed = map[string]bool{"words": true}
		}
	} else {
		switch blockType {
		case "word_bank":
			allowed = map[string]bool{"heading": true, "text": true, "words": true, "extraSlots": true}
		case "sentence", "text_order":
			allowed = map[string]bool{"heading": true, "items": true}
		}
	}
	if allowed == nil {
		return raw
	}
	var obj map[string]json.RawMessage
	if json.Unmarshal(raw, &obj) != nil {
		return raw
	}
	for k := range obj {
		if !allowed[k] {
			delete(obj, k)
		}
	}
	out, err := json.Marshal(obj)
	if err != nil {
		return raw
	}
	return out
}

func (c *Client) generateOnce(ctx context.Context, blockType, topic, level, feedback string) (payload, answer json.RawMessage, err error) {
	scheme, ok := schemes[blockType]
	if !ok {
		return nil, nil, fmt.Errorf("для типа %s генерация не поддерживается", blockType)
	}
	topic = strings.TrimSpace(topic)
	if topic == "" {
		return nil, nil, fmt.Errorf("укажите тему упражнения")
	}
	if level == "" {
		level = "средний (B1)"
	}

	user := fmt.Sprintf("Тип упражнения: %s\nТема: %s\nУровень учеников: %s\nДескриптор уровня: %s\nФормат ответа:\n%s\n\nПроверь перед ответом: содержание соответствует уровню, тема взрослая, ответы не очевидны без понимания.\n%s",
		blockType, topic, level, levelGuide(level), scheme, feedback)
	reqBody := chatRequest{
		Model: "deepseek-chat",
		Messages: []chatMessage{
			{Role: "system", Content: commonRules},
			{Role: "user", Content: user},
		},
		Temperature: 0.45,
		MaxTokens:   8000,
		ResponseFormat: &struct {
			Type string `json:"type"`
		}{Type: "json_object"},
	}
	body, err := json.Marshal(reqBody)
	if err != nil {
		return nil, nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, deepseekURL, bytes.NewReader(body))
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.apiKey)

	res, err := c.http.Do(req)
	if err != nil {
		return nil, nil, fmt.Errorf("DeepSeek недоступен: %w", err)
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		msg := string(data)
		if len(msg) > 200 {
			msg = msg[:200]
		}
		return nil, nil, fmt.Errorf("DeepSeek ответил %d: %s", res.StatusCode, msg)
	}

	var cr chatResponse
	if err := json.Unmarshal(data, &cr); err != nil || len(cr.Choices) == 0 {
		return nil, nil, fmt.Errorf("не понял ответ DeepSeek")
	}
	content := strings.TrimSpace(cr.Choices[0].Message.Content)
	content = strings.TrimPrefix(content, "```json")
	content = strings.TrimPrefix(content, "```")
	content = strings.TrimSuffix(content, "```")

	var generated struct {
		Payload json.RawMessage `json:"payload"`
		Answer  json.RawMessage `json:"answer"`
	}
	if err := json.Unmarshal([]byte(content), &generated); err != nil {
		return nil, nil, fmt.Errorf("DeepSeek вернул не JSON: %.120s", content)
	}
	// Модель иногда отдаёт только payload и теряет answer. Дособерём answer
	// отдельным коротким запросом, а не заставляем учителя ловить ошибку.
	needsAnswer := blockType != "open" && blockType != "essay" && blockType != "voice" && blockType != "wordlist"
	if needsAnswer && (len(generated.Answer) == 0 || strings.TrimSpace(string(generated.Answer)) == "null") {
		if extra, aerr := c.completeAnswer(ctx, blockType, generated.Payload, scheme); aerr == nil {
			generated.Answer = extra
		}
	}

	// Модель иногда добавляет в payload лишние поля (например gaps в word_bank),
	// а валидатор строгий. Оставляем только разрешённые поля.
	generated.Payload = sanitizeBlockFields(blockType, generated.Payload, false)
	generated.Answer = sanitizeBlockFields(blockType, generated.Answer, true)
	if blockType == "word_bank" {
		// если модель не вернула лишние слова — убираем и поле под них
		var ans struct {
			Extras []string `json:"extras"`
		}
		_ = json.Unmarshal(generated.Answer, &ans)
		if len(ans.Extras) == 0 {
			var pm map[string]json.RawMessage
			if json.Unmarshal(generated.Payload, &pm) == nil {
				delete(pm, "extraSlots")
				if b, e := json.Marshal(pm); e == nil {
					generated.Payload = b
				}
			}
		}
	}

	// финальная проверка нашим валидатором блоков
	payload, answer, err = blocks.Validate(blockType, generated.Payload, generated.Answer)
	if err != nil && needsAnswer {
		// payload может быть валидным, а answer — отсутствовать/быть неверным.
		// Просим только answer и пробуем валидацию ещё раз.
		if extra, aerr := c.completeAnswer(ctx, blockType, generated.Payload, scheme); aerr == nil {
			if p2, a2, e2 := blocks.Validate(blockType, generated.Payload, extra); e2 == nil {
				payload, answer, err = p2, a2, nil
			}
		}
	}
	if err != nil {
		return nil, nil, fmt.Errorf("DeepSeek сгенерировал некорректное упражнение: %w (ответ: %.500s)", err, content)
	}
	return payload, answer, nil
}
