package blocks

import (
	"encoding/json"
	"strings"
	"testing"
)

func raw(s string) json.RawMessage { return json.RawMessage(s) }

func TestText(t *testing.T) {
	if _, _, err := Validate("text", raw(`{"heading":"Задание","body":"  Привет!  "}`), nil); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("text", raw(`{"heading":"","body":"   "}`), nil); err == nil {
		t.Fatal("пустой текст прошёл")
	}
	if _, _, err := Validate("text", raw(`{"heading":"","body":"ok"}`), raw(`{"correct":[1]}`)); err == nil {
		t.Fatal("text с answer прошёл")
	}
}

func TestImageStackMediaOnly(t *testing.T) {
	if _, _, err := Validate("image_stack", raw(`{"heading":"","items":[{"url":"https://evil.com/x.png","caption":""}]}`), nil); err == nil {
		t.Fatal("внешняя картинка прошла")
	}
	ok := `{"heading":"","items":[{"url":"/media/a.png","caption":"кот"},{"url":"/media/b.jpg","caption":""}]}`
	if _, _, err := Validate("image_stack", raw(ok), nil); err != nil {
		t.Fatal(err)
	}
}

func TestAudio(t *testing.T) {
	p := `{"heading":"","clips":[{"url":"/media/a.mp3","title":"A","script":"txt","showScript":true}]}`
	if _, _, err := Validate("audio", raw(p), nil); err != nil {
		t.Fatal(err)
	}
	bad := `{"heading":"","clips":[{"url":"/media/a.png","title":"","script":"","showScript":false}]}`
	if _, _, err := Validate("audio", raw(bad), nil); err == nil {
		t.Fatal("картинка вместо аудио прошла")
	}
}

func TestClozeSelect(t *testing.T) {
	p := `{"heading":"","mode":"select","text":"I ￼ to school","gaps":[{"options":["go","went"]}]}`
	a := `{"answers":[["went"]]}`
	if _, _, err := Validate("cloze", raw(p), raw(a)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("cloze", raw(p), raw(`{"answers":[["gone"]]}`)); err == nil {
		t.Fatal("ответ вне вариантов прошёл")
	}
	if _, _, err := Validate("cloze", raw(`{"heading":"","mode":"enter","text":"без пропусков","gaps":[{}]}`), raw(`{"answers":[["x"]]}`)); err == nil {
		t.Fatal("нет плейсхолдера, а пропуск размечен")
	}
}

func TestClozeEnter(t *testing.T) {
	p := `{"heading":"","mode":"enter","text":"He ￼ here","gaps":[{}]}`
	a := `{"answers":[["was","has been"]]}`
	if _, _, err := Validate("cloze", raw(p), raw(a)); err != nil {
		t.Fatal(err)
	}
	// подсказка: [you, get/did you get] → hint + варианты ответа
	hintPayload := `{"heading":"","mode":"enter","text":"￼ it?","gaps":[{"hint":"you, get"}]}`
	hintAnswer := `{"answers":[["did you get"]]}`
	gotPayload, gotAnswer, err := Validate("cloze", raw(hintPayload), raw(hintAnswer))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(gotPayload), `"hint":"you, get"`) {
		t.Fatalf("подсказка потерялась: %s", gotPayload)
	}
	if !strings.Contains(string(gotAnswer), `"did you get"`) {
		t.Fatalf("ответ потерялся: %s", gotAnswer)
	}
}

func TestClozeEnterKeepsOptions(t *testing.T) {
	// Переключение «список → ввод → список» не должно терять варианты:
	// в режиме enter они не нужны ученику, но хранятся для редактора.
	p := `{"heading":"","mode":"enter","text":"He ￼ here","gaps":[{"options":["was","were","is"]}]}`
	got, _, err := Validate("cloze", raw(p), raw(`{"answers":[["was"]]}`))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(got), `"options":["was","were","is"]`) {
		t.Fatalf("варианты потерялись: %s", got)
	}
}

func TestWordBank(t *testing.T) {
	p := `{"heading":"","text":"She ￼ at the trail","words":["Looked","Full","Spoke"]}`
	if _, _, err := Validate("word_bank", raw(p), raw(`{"answers":[["Looked"]]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("word_bank", raw(p), raw(`{"answers":[["Nervous"]]}`)); err == nil {
		t.Fatal("слова нет в банке, а прошло")
	}
	pExtra := `{"heading":"","text":"She ￼ at the trail","words":["Looked","Full","Spoke","Nervous"],"extraSlots":2}`
	if _, _, err := Validate("word_bank", raw(pExtra), raw(`{"answers":[["Looked"]],"extras":["Full","Nervous"]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("word_bank", raw(pExtra), raw(`{"answers":[["Looked"]],"extras":["Full"]}`)); err == nil {
		t.Fatal("число лишних слов не совпало с числом полей, а прошло")
	}
}

func TestTestType(t *testing.T) {
	p := `{"heading":"","timed":false,"points":false,"questions":[{"prompt":"A","options":["1","2","3"]},{"prompt":"B","options":["x","y"]}]}`
	if _, _, err := Validate("test", raw(p), raw(`{"correct":[[1],[0]]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("test", raw(p), raw(`{"correct":[[1]]}`)); err == nil {
		t.Fatal("ответов меньше вопросов")
	}
	if _, _, err := Validate("test", raw(p), raw(`{"correct":[[5],[0]]}`)); err == nil {
		t.Fatal("индекс вне диапазона")
	}
	if _, _, err := Validate("test", raw(`{"heading":"","timed":true,"seconds":0,"points":false,"questions":[{"prompt":"A","options":["1","2"]}]}`), raw(`{"correct":[[0]]}`)); err != nil {
		t.Fatal("таймер без секунд должен подставлять 300")
	}
}

func TestTrueFalse(t *testing.T) {
	p := `{"heading":"","notStated":false,"statements":[{"text":"A"},{"text":"B"}]}`
	if _, _, err := Validate("true_false", raw(p), raw(`{"answers":["true","false"]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("true_false", raw(p), raw(`{"answers":["ns","false"]}`)); err == nil {
		t.Fatal("ns при выключенном notStated прошло")
	}
	p2 := `{"heading":"","notStated":true,"statements":[{"text":"A"}]}`
	if _, _, err := Validate("true_false", raw(p2), raw(`{"answers":["ns"]}`)); err != nil {
		t.Fatal(err)
	}
}

func TestOrder(t *testing.T) {
	p := `{"heading":"","items":["I","go","home"]}`
	if _, _, err := Validate("sentence", raw(p), raw(`{"order":[0,1,2]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("sentence", raw(p), raw(`{"order":[0,1]}`)); err == nil {
		t.Fatal("неполная перестановка прошла")
	}
}

func TestMatchWords(t *testing.T) {
	p := `{"heading":"","left":["a","b"],"right":["1","2","3"]}`
	if _, _, err := Validate("match_words", raw(p), raw(`{"pairs":[[0,0],[1,2]]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("match_words", raw(p), raw(`{"pairs":[[0,0],[0,1]]}`)); err == nil {
		t.Fatal("две пары у одного пункта")
	}
}

func TestDragWordImage(t *testing.T) {
	p := `{"heading":"","images":["/media/a.png","/media/b.png"],"words":["cat","dog"]}`
	if _, _, err := Validate("drag_word_image", raw(p), raw(`{"map":[0,1]}`)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Validate("drag_word_image", raw(p), raw(`{"map":[0,5]}`)); err == nil {
		t.Fatal("картинка вне диапазона")
	}
}

func TestUnknownType(t *testing.T) {
	if _, _, err := Validate("mc", raw(`{}`), nil); err == nil {
		t.Fatal("старый тип mc прошёл")
	}
}
