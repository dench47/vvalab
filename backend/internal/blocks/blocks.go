// Канонические форматы payload/answer блоков урока и валидация по типу.
// Типы блоков: heading + payload + answer.
// Только эти структуры ходят в jsonb-колонки block.payload / block.answer.
package blocks

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
)

// Validate проверяет и нормализует payload/answer по типу блока.
// Возвращает готовые к записи в БД json-значения; ошибки — по-русски, для показа в UI.
func Validate(typ string, payloadRaw, answerRaw json.RawMessage) (json.RawMessage, json.RawMessage, error) {
	switch typ {

	// ---- текстовые блоки ----
	case "text", "article", "note", "private_note":
		var p struct {
			Heading  string `json:"heading"`
			Body     string `json:"body"`
			Exercise bool   `json:"exercise"`
			Fallback bool   `json:"fallback"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Body = strings.TrimSpace(p.Body)
		if p.Body == "" && p.Heading == "" {
			return nil, nil, fmt.Errorf("текст блока пустой")
		}
		if len([]rune(p.Body)) > 20000 {
			return nil, nil, fmt.Errorf("текст слишком длинный (максимум 20000 символов)")
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	case "divider":
		if len(strings.TrimSpace(string(payloadRaw))) > 2 {
			var p struct{}
			if err := decode(payloadRaw, &p); err != nil {
				return nil, nil, err
			}
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return json.RawMessage(`{}`), nil, nil

	// ---- изображения ----
	case "image_stack", "carousel":
		// originalUrl и cropRect — исходник картинки и сохранённая рамка обрезки
		type cropRect struct {
			X int `json:"x"`
			Y int `json:"y"`
			W int `json:"w"`
			H int `json:"h"`
		}
		var p struct {
			Heading string `json:"heading"`
			Items   []struct {
				URL         string    `json:"url"`
				Caption     string    `json:"caption"`
				OriginalURL string    `json:"originalUrl,omitempty"`
				CropRect    *cropRect `json:"cropRect,omitempty"`
			} `json:"items"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Items) < 1 || len(p.Items) > 20 {
			return nil, nil, fmt.Errorf("картинок: от 1 до 20")
		}
		for i := range p.Items {
			p.Items[i].URL = strings.TrimSpace(p.Items[i].URL)
			p.Items[i].Caption = strings.TrimSpace(p.Items[i].Caption)
			if !isMedia(p.Items[i].URL, "image") {
				return nil, nil, fmt.Errorf("картинка №%d: сначала загрузите файл", i+1)
			}
			p.Items[i].OriginalURL = strings.TrimSpace(p.Items[i].OriginalURL)
			if p.Items[i].OriginalURL != "" && !isMedia(p.Items[i].OriginalURL, "image") {
				return nil, nil, fmt.Errorf("картинка №%d: исходник не найден", i+1)
			}
			if r := p.Items[i].CropRect; r != nil && (r.W < 1 || r.H < 1 || r.X < 0 || r.Y < 0) {
				return nil, nil, fmt.Errorf("картинка №%d: кривая рамка обрезки", i+1)
			}
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	case "gif":
		var p struct {
			Heading string `json:"heading"`
			Items   []struct {
				URL string `json:"url"`
			} `json:"items"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Items) < 1 || len(p.Items) > 5 {
			return nil, nil, fmt.Errorf("гифок: от 1 до 5")
		}
		for i := range p.Items {
			p.Items[i].URL = strings.TrimSpace(p.Items[i].URL)
			if !isMedia(p.Items[i].URL, "image") {
				return nil, nil, fmt.Errorf("гифка №%d: сначала загрузите файл", i+1)
			}
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	// ---- аудио/видео ----
	case "audio":
		var p struct {
			Heading string `json:"heading"`
			Clips   []struct {
				URL        string `json:"url"`
				Title      string `json:"title"`
				Script     string `json:"script"`
				ShowScript bool   `json:"showScript"`
			} `json:"clips"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Clips) < 1 || len(p.Clips) > 10 {
			return nil, nil, fmt.Errorf("аудио: от 1 до 10 файлов")
		}
		for i := range p.Clips {
			p.Clips[i].URL = strings.TrimSpace(p.Clips[i].URL)
			p.Clips[i].Title = strings.TrimSpace(p.Clips[i].Title)
			p.Clips[i].Script = strings.TrimSpace(p.Clips[i].Script)
			if !isMedia(p.Clips[i].URL, "audio") {
				return nil, nil, fmt.Errorf("аудио №%d: сначала загрузите файл", i+1)
			}
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	case "video":
		var p struct {
			Heading string `json:"heading"`
			URL     string `json:"url"`
			Label   string `json:"label"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Label = strings.TrimSpace(p.Label)
		if !isHTTP(p.URL) {
			return nil, nil, fmt.Errorf("видео: нужна ссылка (https://…)")
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	// ---- ссылки и внешние материалы ----
	case "link", "embed":
		var p struct {
			Heading  string `json:"heading"`
			Provider string `json:"provider"`
			URL      string `json:"url"`
			Label    string `json:"label"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Label = strings.TrimSpace(p.Label)
		if !isHTTP(p.URL) {
			return nil, nil, fmt.Errorf("нужна ссылка https://…")
		}
		if len(p.URL) > 1000 {
			return nil, nil, fmt.Errorf("ссылка слишком длинная")
		}
		if typ == "embed" {
			switch p.Provider {
			case "wordwall", "learningapps", "pdf", "miro", "genially":
			default:
				return nil, nil, fmt.Errorf("неизвестный внешний сервис: %s", p.Provider)
			}
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	// ---- тест ----
	case "test":
		var p struct {
			Heading   string `json:"heading"`
			Timed     bool   `json:"timed"`
			Seconds   int    `json:"seconds"`
			Multiple  bool   `json:"multiple"`
			Points    bool   `json:"points"` // legacy: старые тесты содержат, не используем
			Questions []struct {
				Prompt  string   `json:"prompt"`
				Options []string `json:"options"`
			} `json:"questions"`
		}
		var a struct {
			Correct [][]int `json:"correct"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы правильные ответы теста")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Questions) < 1 || len(p.Questions) > 50 {
			return nil, nil, fmt.Errorf("вопросов: от 1 до 50")
		}
		if len(a.Correct) != len(p.Questions) {
			return nil, nil, fmt.Errorf("верных ответов должно быть столько же, сколько вопросов")
		}
		if p.Timed {
			if p.Seconds <= 0 {
				p.Seconds = 300
			}
			if p.Seconds < 10 || p.Seconds > 7200 {
				return nil, nil, fmt.Errorf("время теста: от 10 до 7200 секунд")
			}
		} else {
			p.Seconds = 0
		}
		for i := range p.Questions {
			p.Questions[i].Prompt = strings.TrimSpace(p.Questions[i].Prompt)
			opts := p.Questions[i].Options
			if len(opts) < 2 || len(opts) > 50 {
				return nil, nil, fmt.Errorf("вопрос №%d: вариантов от 2 до 50", i+1)
			}
			for j := range opts {
				opts[j] = strings.TrimSpace(opts[j])
				if opts[j] == "" {
					return nil, nil, fmt.Errorf("вопрос №%d: вариант №%d пустой", i+1, j+1)
				}
			}
			if err := checkIndexes(a.Correct[i], len(opts), true); err != nil {
				return nil, nil, fmt.Errorf("вопрос №%d: %v", i+1, err)
			}
			if len(a.Correct[i]) == len(opts) {
				return nil, nil, fmt.Errorf("вопрос №%d: не могут быть верными все варианты", i+1)
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	case "true_false":
		var p struct {
			Heading    string `json:"heading"`
			NotStated  bool   `json:"notStated"`
			Statements []struct {
				Text string `json:"text"`
			} `json:"statements"`
		}
		var a struct {
			Answers []string `json:"answers"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы верные утверждения")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Statements) < 1 || len(p.Statements) > 40 {
			return nil, nil, fmt.Errorf("утверждений: от 1 до 40")
		}
		if len(a.Answers) != len(p.Statements) {
			return nil, nil, fmt.Errorf("ответов должно быть столько же, сколько утверждений")
		}
		for i := range p.Statements {
			p.Statements[i].Text = strings.TrimSpace(p.Statements[i].Text)
			if p.Statements[i].Text == "" {
				return nil, nil, fmt.Errorf("утверждение №%d пустое", i+1)
			}
			switch a.Answers[i] {
			case "true", "false":
			case "ns":
				if !p.NotStated {
					return nil, nil, fmt.Errorf("утверждение №%d: «не сказано» выключено", i+1)
				}
			default:
				return nil, nil, fmt.Errorf("утверждение №%d: ответ true/false/ns", i+1)
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	// ---- пропуски ----
	case "cloze":
		var p struct {
			Heading string `json:"heading"`
			Mode    string `json:"mode"`
			Text    string `json:"text"`
			Gaps    []struct {
				Options []string `json:"options"`
				Hint    string   `json:"hint"` // подсказка: «you, get» в [you, get/did you get]
			} `json:"gaps"`
		}
		var a struct {
			Answers [][]string `json:"answers"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы правильные ответы")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if p.Mode != "select" && p.Mode != "enter" {
			return nil, nil, fmt.Errorf("режим пропусков: select или enter")
		}
		n := strings.Count(p.Text, "\uFFFC")
		if len(p.Gaps) < 1 || len(p.Gaps) > 200 || n != len(p.Gaps) {
			return nil, nil, fmt.Errorf("в тексте пропусков %d, а размечено %d", n, len(p.Gaps))
		}
		if len(a.Answers) != len(p.Gaps) {
			return nil, nil, fmt.Errorf("ответов должно быть столько же, сколько пропусков")
		}
		for i := range p.Gaps {
			p.Gaps[i].Hint = strings.TrimSpace(p.Gaps[i].Hint)
			variants := cleanList(a.Answers[i])
			// пустой список = пропуск без верного ответа: проверяет учитель
			a.Answers[i] = variants
			if p.Mode == "select" {
				opts := cleanList(p.Gaps[i].Options)
				if len(opts) < 1 {
					return nil, nil, fmt.Errorf("пропуск №%d: для списка нужен вариант", i+1)
				}
				for _, v := range variants {
					if !containsFold(opts, v) {
						return nil, nil, fmt.Errorf("пропуск №%d: ответа нет среди вариантов", i+1)
					}
				}
				p.Gaps[i].Options = opts
			} else {
				// Варианты не нужны ученику в режиме ввода, но сохраняем их:
				// иначе переключение «список → ввод → список» в редакторе
				// теряет варианты, и учитель видит только «вариант 2».
				opts := cleanList(p.Gaps[i].Options)
				if len(opts) > 50 {
					return nil, nil, fmt.Errorf("пропуск №%d: слишком много вариантов", i+1)
				}
				if len(opts) == 0 {
					p.Gaps[i].Options = nil
				} else {
					p.Gaps[i].Options = opts
				}
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	case "word_bank":
		var p struct {
			Heading    string   `json:"heading"`
			Text       string   `json:"text"`
			Words      []string `json:"words"`
			ExtraSlots int      `json:"extraSlots"`
		}
		var a struct {
			Answers [][]string `json:"answers"`
			Extras  []string   `json:"extras"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы правильные слова")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Words = cleanList(p.Words)
		if len(p.Words) < 1 || len(p.Words) > 50 {
			return nil, nil, fmt.Errorf("слов в банке: от 1 до 50")
		}
		n := strings.Count(p.Text, "\uFFFC")
		if len(a.Answers) < 1 || len(a.Answers) > 50 || n != len(a.Answers) {
			return nil, nil, fmt.Errorf("в тексте пропусков %d, а ответов %d", n, len(a.Answers))
		}
		for i := range a.Answers {
			variants := cleanList(a.Answers[i])
			// пропуск без отмеченного слова проверяет учитель
			for _, v := range variants {
				if !containsFold(p.Words, v) {
					return nil, nil, fmt.Errorf("пропуск №%d: слова «%s» нет в банке", i+1, v)
				}
			}
			a.Answers[i] = variants
		}
		if p.ExtraSlots < 0 || p.ExtraSlots > 50 {
			return nil, nil, fmt.Errorf("полей для лишних слов: от 0 до 50")
		}
		if p.ExtraSlots > 0 {
			extras := cleanList(a.Extras)
			if len(extras) != p.ExtraSlots {
				return nil, nil, fmt.Errorf("лишних слов %d, а полей %d", len(extras), p.ExtraSlots)
			}
			for _, extra := range extras {
				if !containsFold(p.Words, extra) {
					return nil, nil, fmt.Errorf("лишнего слова «%s» нет в банке", extra)
				}
				for _, variants := range a.Answers {
					if containsFold(variants, extra) {
						return nil, nil, fmt.Errorf("слово «%s» не может быть и ответом, и лишним", extra)
					}
				}
			}
			a.Extras = extras
		} else {
			a.Extras = nil
		}
		return must(marshal(p)), must(marshal(a)), nil

	// ---- порядок ----
	case "sentence", "text_order":
		var p struct {
			Heading string   `json:"heading"`
			Items   []string `json:"items"`
		}
		var a struct {
			Order []int `json:"order"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не задан правильный порядок")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Items = cleanList(p.Items)
		if len(p.Items) < 2 || len(p.Items) > 30 {
			return nil, nil, fmt.Errorf("пунктов: от 2 до 30")
		}
		if !isPermutation(a.Order, len(p.Items)) {
			return nil, nil, fmt.Errorf("порядок должен содержать каждый пункт один раз")
		}
		// канон: пункты уже в верном порядке
		a.Order = identity(len(p.Items))
		return must(marshal(p)), must(marshal(a)), nil

	// ---- сопоставление ----
	case "match_words":
		var p struct {
			Heading string   `json:"heading"`
			Left    []string `json:"left"`
			Right   []string `json:"right"`
		}
		var a struct {
			Pairs [][2]int `json:"pairs"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы пары")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Left = cleanList(p.Left)
		p.Right = cleanList(p.Right)
		if len(p.Left) < 2 || len(p.Left) > 30 || len(p.Right) < 2 || len(p.Right) > 30 {
			return nil, nil, fmt.Errorf("в каждой колонке: от 2 до 30 пунктов")
		}
		if len(a.Pairs) != len(p.Left) {
			return nil, nil, fmt.Errorf("пар должно быть столько же, сколько пунктов слева")
		}
		seen := map[int]bool{}
		for _, pair := range a.Pairs {
			l, r := pair[0], pair[1]
			if l < 0 || l >= len(p.Left) || r < 0 || r >= len(p.Right) {
				return nil, nil, fmt.Errorf("пара вне диапазона колонок")
			}
			if seen[l] {
				return nil, nil, fmt.Errorf("у пункта слева может быть только одна пара")
			}
			seen[l] = true
		}
		return must(marshal(p)), must(marshal(a)), nil

	case "columns":
		var p struct {
			Heading string   `json:"heading"`
			Columns []string `json:"columns"`
			Words   []string `json:"words"`
		}
		var a struct {
			Columns []int `json:"columns"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы верные колонки")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Columns = cleanList(p.Columns)
		p.Words = cleanList(p.Words)
		if len(p.Columns) < 2 || len(p.Columns) > 8 {
			return nil, nil, fmt.Errorf("колонок: от 2 до 8")
		}
		if len(p.Words) < 2 || len(p.Words) > 200 {
			return nil, nil, fmt.Errorf("слов: от 2 до 200")
		}
		if len(a.Columns) != len(p.Words) {
			return nil, nil, fmt.Errorf("верных колонок должно быть столько же, сколько слов")
		}
		for _, c := range a.Columns {
			if c < 0 || c >= len(p.Columns) {
				return nil, nil, fmt.Errorf("верная колонка вне списка")
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	// ---- слова ----
	case "unscramble":
		var p struct {
			Heading string `json:"heading"`
			Items   []struct {
				Word string `json:"word"`
				Tip  string `json:"tip"`
			} `json:"items"`
		}
		var a struct {
			Words []string `json:"words"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы слова")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Items) < 1 || len(p.Items) > 30 {
			return nil, nil, fmt.Errorf("слов: от 1 до 30")
		}
		if len(a.Words) != len(p.Items) {
			return nil, nil, fmt.Errorf("ответов должно быть столько же, сколько слов")
		}
		for i := range p.Items {
			p.Items[i].Word = strings.TrimSpace(p.Items[i].Word)
			p.Items[i].Tip = strings.TrimSpace(p.Items[i].Tip)
			if p.Items[i].Word == "" || len([]rune(p.Items[i].Word)) > 40 {
				return nil, nil, fmt.Errorf("слово №%d: пустое или слишком длинное", i+1)
			}
			a.Words[i] = strings.TrimSpace(a.Words[i])
			if a.Words[i] == "" {
				return nil, nil, fmt.Errorf("слово №%d: пустой ответ", i+1)
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	case "wordlist":
		var p struct {
			Heading string `json:"heading"`
			Lang    string `json:"lang"`
			Words   []struct {
				Word        string `json:"word"`
				Translation string `json:"translation"`
			} `json:"words"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Lang = strings.ToLower(strings.TrimSpace(p.Lang))
		if p.Lang != "en" && p.Lang != "de" && p.Lang != "ru" {
			p.Lang = "en"
		}
		if len(p.Words) < 1 || len(p.Words) > 200 {
			return nil, nil, fmt.Errorf("слов: от 1 до 200")
		}
		for i := range p.Words {
			p.Words[i].Word = strings.TrimSpace(p.Words[i].Word)
			p.Words[i].Translation = strings.TrimSpace(p.Words[i].Translation)
			if p.Words[i].Word == "" {
				return nil, nil, fmt.Errorf("слово №%d пустое", i+1)
			}
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	// ---- открытые задания ----
	case "essay":
		var p struct {
			Heading    string `json:"heading"`
			Prompt     string `json:"prompt"`
			Image      string `json:"image"`
			AnswerOnly bool   `json:"answerOnly"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Prompt = strings.TrimSpace(p.Prompt)
		p.Image = strings.TrimSpace(p.Image)
		// «Заметки»: пустая карточка с полем для письма — это нормально
		_ = p
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	case "voice":
		var p struct {
			Heading string `json:"heading"`
			Prompt  string `json:"prompt"`
			Seconds int    `json:"seconds"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		p.Heading = strings.TrimSpace(p.Heading)
		p.Prompt = strings.TrimSpace(p.Prompt)
		if p.Heading == "" && p.Prompt == "" {
			return nil, nil, fmt.Errorf("задание для голоса пустое")
		}
		if p.Seconds == 0 {
			p.Seconds = 60
		}
		if p.Seconds < 5 || p.Seconds > 600 {
			return nil, nil, fmt.Errorf("длительность записи: от 5 до 600 секунд")
		}
		if err := noAnswer(answerRaw); err != nil {
			return nil, nil, err
		}
		return must(marshal(p)), nil, nil

	// ---- слова и картинки ----
	case "drag_word_image":
		var p struct {
			Heading string   `json:"heading"`
			Images  []string `json:"images"`
			Words   []string `json:"words"`
		}
		var a struct {
			Map []int `json:"map"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не задано, какое слово к какой картинке")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Images) < 1 || len(p.Images) > 50 {
			return nil, nil, fmt.Errorf("картинок: от 1 до 50")
		}
		for i := range p.Images {
			p.Images[i] = strings.TrimSpace(p.Images[i])
			if !isMedia(p.Images[i], "image") {
				return nil, nil, fmt.Errorf("картинка №%d: сначала загрузите файл", i+1)
			}
		}
		p.Words = cleanList(p.Words)
		if len(p.Words) < 1 || len(p.Words) > 40 {
			return nil, nil, fmt.Errorf("слов: от 1 до 40")
		}
		if len(a.Map) != len(p.Words) {
			return nil, nil, fmt.Errorf("соответствий должно быть столько же, сколько слов")
		}
		for i, img := range a.Map {
			if img < 0 || img >= len(p.Images) {
				return nil, nil, fmt.Errorf("слово №%d: картинка вне списка", i+1)
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	case "enter_word_image":
		var p struct {
			Heading string   `json:"heading"`
			Images  []string `json:"images"`
		}
		var a struct {
			Answers [][]string `json:"answers"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы правильные слова")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Images) < 1 || len(p.Images) > 50 {
			return nil, nil, fmt.Errorf("картинок: от 1 до 50")
		}
		for i := range p.Images {
			p.Images[i] = strings.TrimSpace(p.Images[i])
			if !isMedia(p.Images[i], "image") {
				return nil, nil, fmt.Errorf("картинка №%d: сначала загрузите файл", i+1)
			}
		}
		if len(a.Answers) != len(p.Images) {
			return nil, nil, fmt.Errorf("ответов должно быть столько же, сколько картинок")
		}
		for i := range a.Answers {
			a.Answers[i] = cleanList(a.Answers[i])
			if len(a.Answers[i]) == 0 {
				return nil, nil, fmt.Errorf("картинка №%d: пустой ответ", i+1)
			}
		}
		return must(marshal(p)), must(marshal(a)), nil

	case "select_word_image":
		var p struct {
			Heading string   `json:"heading"`
			Images  []string `json:"images"`
			Items   []struct {
				Options []string `json:"options"`
			} `json:"items"`
		}
		var a struct {
			Correct []int `json:"correct"`
		}
		if err := decode(payloadRaw, &p); err != nil {
			return nil, nil, err
		}
		if err := decode(answerRaw, &a); err != nil {
			return nil, nil, fmt.Errorf("не заданы верные варианты")
		}
		p.Heading = strings.TrimSpace(p.Heading)
		if len(p.Images) < 1 || len(p.Images) > 50 {
			return nil, nil, fmt.Errorf("картинок: от 1 до 50")
		}
		for i := range p.Images {
			p.Images[i] = strings.TrimSpace(p.Images[i])
			if !isMedia(p.Images[i], "image") {
				return nil, nil, fmt.Errorf("картинка №%d: сначала загрузите файл", i+1)
			}
		}
		if len(p.Items) != len(p.Images) || len(a.Correct) != len(p.Images) {
			return nil, nil, fmt.Errorf("вариантов и ответов должно быть по числу картинок")
		}
		for i := range p.Items {
			p.Items[i].Options = cleanList(p.Items[i].Options)
			if len(p.Items[i].Options) < 2 {
				return nil, nil, fmt.Errorf("картинка №%d: нужно 2+ варианта", i+1)
			}
			if a.Correct[i] < 0 || a.Correct[i] >= len(p.Items[i].Options) {
				return nil, nil, fmt.Errorf("картинка №%d: верный вариант вне списка", i+1)
			}
		}
		return must(marshal(p)), must(marshal(a)), nil
	}
	return nil, nil, fmt.Errorf("неизвестный тип блока: %s", typ)
}

// AutoCheckable — типы с серверной автопроверкой (answer обязателен).
func AutoCheckable(typ string) bool {
	switch typ {
	case "test", "true_false", "cloze", "word_bank", "sentence", "text_order",
		"match_words", "columns", "unscramble", "drag_word_image", "enter_word_image", "select_word_image":
		return true
	}
	return false
}

// Code — канонический код типа (для API каталога).
var Types = []string{
	"text", "article", "note", "private_note", "divider",
	"image_stack", "carousel", "gif", "audio", "video",
	"link", "embed", "test", "true_false",
	"cloze", "word_bank", "sentence", "text_order", "match_words", "columns",
	"wordlist", "unscramble", "essay", "voice",
	"drag_word_image", "enter_word_image", "select_word_image",
}

func decode(raw []byte, dst any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return fmt.Errorf("не понял содержимое блока")
	}
	return nil
}

func marshal(v any) (json.RawMessage, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return json.RawMessage(b), nil
}

func must(raw json.RawMessage, err error) json.RawMessage {
	if err != nil {
		panic(err)
	}
	return raw
}

func noAnswer(answerRaw json.RawMessage) error {
	s := strings.TrimSpace(string(answerRaw))
	if s == "" || s == "null" {
		return nil
	}
	return fmt.Errorf("у этого типа блока не бывает правильных ответов")
}

func checkIndexes(idx []int, n int, distinct bool) error {
	if len(idx) == 0 {
		return fmt.Errorf("отметьте верные варианты")
	}
	seen := map[int]bool{}
	for _, i := range idx {
		if i < 0 || i >= n {
			return fmt.Errorf("верный вариант вне списка")
		}
		if distinct && seen[i] {
			return fmt.Errorf("верный вариант отмечен дважды")
		}
		seen[i] = true
	}
	return nil
}

func trimAll(ss []string) {
	for i := range ss {
		ss[i] = strings.TrimSpace(ss[i])
	}
}

// cleanList — обрезает пробелы и выбрасывает пустые строки.
func cleanList(ss []string) []string {
	out := make([]string, 0, len(ss))
	for _, s := range ss {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}

func containsFold(list []string, v string) bool {
	for _, s := range list {
		if strings.EqualFold(strings.TrimSpace(s), strings.TrimSpace(v)) {
			return true
		}
	}
	return false
}

func identity(n int) []int {
	out := make([]int, n)
	for i := range out {
		out[i] = i
	}
	return out
}

func isPermutation(order []int, n int) bool {
	if len(order) != n {
		return false
	}
	seen := make([]bool, n)
	for _, i := range order {
		if i < 0 || i >= n || seen[i] {
			return false
		}
		seen[i] = true
	}
	return true
}

func isHTTP(u string) bool {
	parsed, err := url.Parse(strings.TrimSpace(u))
	if err != nil || parsed.Host == "" {
		return false
	}
	return parsed.Scheme == "http" || parsed.Scheme == "https"
}

// isMedia: файл лежит у нас в /media и с нужным расширением.
func isMedia(u, kind string) bool {
	u = strings.TrimSpace(u)
	// аудио можно отдавать напрямую по внешней ссылке, если файл не удалось перезалить
	if kind == "audio" && (strings.HasPrefix(u, "https://") || strings.HasPrefix(u, "http://")) {
		low := strings.ToLower(u)
		for _, ext := range []string{".mp3", ".m4a", ".ogg", ".wav", ".aac"} {
			if strings.HasSuffix(low, ext) {
				return true
			}
		}
		return false
	}
	if !strings.HasPrefix(u, "/media/") {
		return false
	}
	u = strings.ToLower(u)
	switch kind {
	case "image":
		for _, ext := range []string{".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"} {
			if strings.HasSuffix(u, ext) {
				return true
			}
		}
	case "audio":
		for _, ext := range []string{".mp3", ".m4a", ".ogg", ".wav", ".aac"} {
			if strings.HasSuffix(u, ext) {
				return true
			}
		}
	}
	return false
}
