// Серверная автопроверка закрытых типов заданий.
// Правильные ответы (block.answer) ученику не отдаются — сравнение только здесь.
package check

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// Result — итог автопроверки: верно/неверно + показать правильный ответ.
type Result struct {
	OK      bool            `json:"ok"`
	Correct json.RawMessage `json:"correct,omitempty"`
	// Fields — по каждому пропуску/вопросу: верно или нет. Значения ответов
	// сюда не попадают и ученику не раскрываются.
	Fields []bool `json:"fields,omitempty"`
}

// Answer автопроверяет ответ ученика. correctRaw — block.answer.
func Answer(blockType string, studentRaw, correctRaw json.RawMessage, payloadRaw ...json.RawMessage) (Result, error) {
	switch blockType {
	case "test":
		var student [][]int
		var correct struct {
			Correct [][]int `json:"correct"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		if len(student) != len(correct.Correct) {
			fields := make([]bool, len(correct.Correct))
			return Result{OK: false, Correct: correctRaw, Fields: fields}, nil
		}
		fields := make([]bool, len(correct.Correct))
		ok := true
		for i := range correct.Correct {
			fields[i] = sameSet(student[i], correct.Correct[i])
			if !fields[i] {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "true_false":
		var student []string
		var c struct {
			Answers []string `json:"answers"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &c); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		if len(student) != len(c.Answers) {
			fields := make([]bool, len(c.Answers))
			return Result{OK: false, Correct: correctRaw, Fields: fields}, nil
		}
		fields := make([]bool, len(c.Answers))
		ok := true
		for i := range c.Answers {
			fields[i] = strings.TrimSpace(strings.ToLower(student[i])) == c.Answers[i]
			if !fields[i] {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "word_bank":
		var student []string
		var correct struct {
			Answers [][]string `json:"answers"`
			Extras  []string   `json:"extras"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		gaps := len(correct.Answers)
		extras := len(correct.Extras)
		if len(student) != gaps+extras {
			fields := make([]bool, gaps+extras)
			return Result{OK: false, Correct: correctRaw, Fields: fields}, nil
		}
		fields := make([]bool, gaps+extras)
		ok := true
		for i, variants := range correct.Answers {
			fields[i] = containsNorm(variants, student[i])
			if !fields[i] {
				ok = false
			}
		}
		// Порядок полей для лишних слов не важен: проверяем набор.
		if extras > 0 {
			extraOK := sameWordSet(student[gaps:], correct.Extras)
			for i := gaps; i < len(fields); i++ {
				fields[i] = extraOK
			}
			if !extraOK {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "cloze", "enter_word_image":
		var student []string
		var correct struct {
			Answers [][]string `json:"answers"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		if len(student) != len(correct.Answers) {
			fields := make([]bool, len(correct.Answers))
			return Result{OK: false, Correct: correctRaw, Fields: fields}, nil
		}
		fields := make([]bool, len(correct.Answers))
		ok := true
		for i, variants := range correct.Answers {
			fields[i] = containsNorm(variants, student[i])
			if !fields[i] {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "sentence", "text_order":
		var student []int
		var correct struct {
			Order []int `json:"order"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		// слова в предложении могут повторяться («to … to»): сравниваем текст на позициях,
		// а не индексы, иначе одинаковый визуально ответ считался бы неверным
		var items []string
		if len(payloadRaw) > 0 && len(payloadRaw[0]) > 0 {
			var pp struct {
				Items []string `json:"items"`
			}
			if err := decode(payloadRaw[0], &pp); err == nil {
				items = pp.Items
			}
		}
		if len(items) == len(correct.Order) {
			ok := len(student) == len(correct.Order)
			fields := make([]bool, len(correct.Order))
			for i := range correct.Order {
				si, ci := -1, -1
				if i < len(student) {
					si = student[i]
				}
				ci = correct.Order[i]
				if si >= 0 && si < len(items) && ci >= 0 && ci < len(items) {
					fields[i] = items[si] == items[ci]
				}
				if !fields[i] {
					ok = false
				}
			}
			// дополнительно проверяем, что набор слов совпадает (без потерь/дублей)
			if ok {
				a := make([]string, 0, len(student))
				b := make([]string, 0, len(correct.Order))
				for _, i := range student {
					if i >= 0 && i < len(items) {
						a = append(a, items[i])
					}
				}
				for _, i := range correct.Order {
					if i >= 0 && i < len(items) {
						b = append(b, items[i])
					}
				}
				sort.Strings(a)
				sort.Strings(b)
				ok = equalStrings(a, b)
			}
			return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil
		}
		fields := make([]bool, len(correct.Order))
		ok := len(student) == len(correct.Order)
		for i := range correct.Order {
			if i < len(student) && student[i] == correct.Order[i] {
				fields[i] = true
			} else {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "match_words":
		var student [][2]int
		var correct struct {
			Pairs [][2]int `json:"pairs"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		fields := make([]bool, len(correct.Pairs))
		ok := len(student) == len(correct.Pairs)
		for _, cp := range correct.Pairs {
			found := false
			for _, sp := range student {
				if sp[0] == cp[0] && sp[1] == cp[1] {
					found = true
					break
				}
			}
			if cp[0] >= 0 && cp[0] < len(fields) {
				fields[cp[0]] = found
			}
			if !found {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "columns":
		var student []int
		var correct struct {
			Columns []int `json:"columns"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		fields := make([]bool, len(correct.Columns))
		ok := len(student) == len(correct.Columns)
		for i := range correct.Columns {
			if i < len(student) && student[i] == correct.Columns[i] {
				fields[i] = true
			} else {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil

	case "drag_word_image":
		var student []int
		var correct struct {
			Map []int `json:"map"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		// Поле здесь — картинка: считаем результат по каждой отдельно, чтобы у неё
		// были свои точки попыток и своё «закрыто» (как у пропусков в 1.3).
		fields := wordImageFields(student, correct.Map)
		return Result{OK: equalInts(student, correct.Map), Correct: correctRaw, Fields: fields}, nil

	case "select_word_image":
		var student []int
		var correct struct {
			Correct []int `json:"correct"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		return Result{OK: equalInts(student, correct.Correct), Correct: correctRaw}, nil

	case "unscramble":
		var student []string
		var correct struct {
			Words []string `json:"words"`
		}
		if err := decode(studentRaw, &student); err != nil {
			return Result{}, fmt.Errorf("кривой формат ответа")
		}
		if err := decode(correctRaw, &correct); err != nil {
			return Result{}, fmt.Errorf("в блоке нет правильного ответа")
		}
		if len(student) != len(correct.Words) {
			fields := make([]bool, len(correct.Words))
			return Result{OK: false, Correct: correctRaw, Fields: fields}, nil
		}
		fields := make([]bool, len(correct.Words))
		ok := true
		for i := range correct.Words {
			// в «собери слово из букв» пробелы не часть ответа:
			// «skating rink» и «skatingrink» — одно и то же
			fields[i] = normWord(student[i]) == normWord(correct.Words[i])
			if !fields[i] {
				ok = false
			}
		}
		return Result{OK: ok, Correct: correctRaw, Fields: fields}, nil
	}
	return Result{}, fmt.Errorf("тип %s не автопроверяется", blockType)
}

// Normalize — публичная нормализация текстового ответа (для импорта и тестов).
func Normalize(s string) string { return norm(s) }

func decode(raw []byte, dst any) error {
	return json.Unmarshal(raw, dst)
}

func sameSet(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	sa := append([]int(nil), a...)
	sb := append([]int(nil), b...)
	sort.Ints(sa)
	sort.Ints(sb)
	for i := range sa {
		if sa[i] != sb[i] {
			return false
		}
	}
	return true
}

// wordImageFields — результат по каждой картинке: совпадает ли набор слов на ней.
func wordImageFields(student, correct []int) []bool {
	maxImg := -1
	for _, img := range correct {
		if img > maxImg {
			maxImg = img
		}
	}
	if maxImg < 0 {
		return nil
	}
	fields := make([]bool, maxImg+1)
	for img := 0; img <= maxImg; img++ {
		ok := true
		for wi, want := range correct {
			got := -1
			if wi < len(student) {
				got = student[wi]
			}
			if (want == img) != (got == img) {
				ok = false
				break
			}
		}
		fields[img] = ok
	}
	return fields
}

func equalStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func equalInts(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func samePairs(a, b [][2]int) bool {
	if len(a) != len(b) {
		return false
	}
	key := func(p [2]int) int { return p[0]*1000 + p[1] }
	ka := make([]int, len(a))
	kb := make([]int, len(b))
	for i := range a {
		ka[i] = key(a[i])
		kb[i] = key(b[i])
	}
	sort.Ints(ka)
	sort.Ints(kb)
	for i := range ka {
		if ka[i] != kb[i] {
			return false
		}
	}
	return true
}

func containsNorm(variants []string, got string) bool {
	g := norm(got)
	for _, v := range variants {
		if norm(v) == g {
			return true
		}
	}
	return false
}

// sameWordSet — сравнение набора слов без учёта порядка (поля «лишние слова»).
func sameWordSet(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	used := make([]bool, len(b))
	for _, x := range a {
		found := false
		for i, y := range b {
			if !used[i] && norm(x) == norm(y) {
				used[i] = true
				found = true
				break
			}
		}
		if !found {
			return false
		}
	}
	return true
}

// norm — нормализация ответа: пробелы, регистр, кавычки/апострофы, «ё», ведущие нули.
// normWord — как norm, но без пробелов вообще (для сборки слова из букв).
func normWord(s string) string {
	return strings.Join(strings.Fields(norm(s)), "")
}

func norm(s string) string {
	s = strings.TrimSpace(s)
	s = strings.ToLower(s)
	s = strings.ReplaceAll(s, "’", "'")
	s = strings.ReplaceAll(s, "‘", "'")
	s = strings.ReplaceAll(s, "`", "'")
	s = strings.ReplaceAll(s, "«", "\"")
	s = strings.ReplaceAll(s, "»", "\"")
	s = strings.ReplaceAll(s, "ё", "е")
	s = strings.Join(strings.Fields(s), " ")
	if n, err := strconv.Atoi(s); err == nil {
		return strconv.Itoa(n)
	}
	return s
}
