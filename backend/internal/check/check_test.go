package check

import (
	"encoding/json"
	"testing"
)

func raw(s string) json.RawMessage { return json.RawMessage(s) }

func TestTestType(t *testing.T) {
	ok, err := Answer("test", raw(`[[1,0],[2]]`), raw(`{"correct":[[0,1],[2]]}`))
	if err != nil || !ok.OK {
		t.Fatalf("порядок внутри вопроса не важен: ok=%v err=%v", ok.OK, err)
	}
	ok, _ = Answer("test", raw(`[[0],[2]]`), raw(`{"correct":[[0,1],[2]]}`))
	if ok.OK {
		t.Fatal("неполный ответ засчитан")
	}
}

func TestClozeNorm(t *testing.T) {
	ok, err := Answer("cloze", raw(`["  Went ","don’t"]`), raw(`{"answers":[["went"],["do not"]]}`))
	if err == nil && ok.OK {
		t.Fatal("неточный ответ засчитан")
	}
	ok, err = Answer("cloze", raw(`["  Went ","don’t"]`), raw(`{"answers":[["went"],["don't"]]}`))
	if err != nil || !ok.OK {
		t.Fatalf("регистр/пробелы/апострофы должны прощаться: ok=%v err=%v", ok.OK, err)
	}
	ok, _ = Answer("cloze", raw(`["went","dont"]`), raw(`{"answers":[["went"],["don't"]]}`))
	if ok.OK {
		t.Fatal("неверный пропуск засчитан")
	}
}

func TestWordBank(t *testing.T) {
	ok, err := Answer("word_bank", raw(`["Looked"]`), raw(`{"answers":[["looked"]]}`))
	if err != nil || !ok.OK {
		t.Fatalf("ok=%v err=%v", ok.OK, err)
	}
	// Поля «лишние слова»: порядок не важен, набор должен совпасть.
	ok, err = Answer("word_bank", raw(`["looked","Michael","Ellie"]`), raw(`{"answers":[["looked"]],"extras":["Ellie","Michael"]}`))
	if err != nil || !ok.OK {
		t.Fatalf("лишние слова в другом порядке: ok=%v err=%v", ok.OK, err)
	}
	ok, _ = Answer("word_bank", raw(`["looked","Michael","Nervous"]`), raw(`{"answers":[["looked"]],"extras":["Ellie","Michael"]}`))
	if ok.OK {
		t.Fatal("неверный набор лишних слов засчитан")
	}
}

func TestTrueFalse(t *testing.T) {
	ok, err := Answer("true_false", raw(`["true","ns"]`), raw(`{"answers":["true","ns"]}`))
	if err != nil || !ok.OK {
		t.Fatalf("ok=%v err=%v", ok.OK, err)
	}
	ok, _ = Answer("true_false", raw(`["true","false"]`), raw(`{"answers":["true","ns"]}`))
	if ok.OK {
		t.Fatal("ns принят за false")
	}
}

func TestOrder(t *testing.T) {
	ok, err := Answer("sentence", raw(`[0,1,2]`), raw(`{"order":[0,1,2]}`))
	if err != nil || !ok.OK {
		t.Fatalf("ok=%v err=%v", ok.OK, err)
	}
	ok, _ = Answer("sentence", raw(`[0,2,1]`), raw(`{"order":[0,1,2]}`))
	if ok.OK {
		t.Fatal("перестановка засчитана")
	}
}

func TestMatchWords(t *testing.T) {
	ok, err := Answer("match_words", raw(`[[1,1],[0,0]]`), raw(`{"pairs":[[0,0],[1,1]]}`))
	if err != nil || !ok.OK {
		t.Fatalf("порядок пар не важен: ok=%v err=%v", ok.OK, err)
	}
	ok, _ = Answer("match_words", raw(`[[0,1],[1,0]]`), raw(`{"pairs":[[0,0],[1,1]]}`))
	if ok.OK {
		t.Fatal("перепутанные пары засчитаны")
	}
}

func TestUnscramble(t *testing.T) {
	ok, err := Answer("unscramble", raw(`["environment"]`), raw(`{"words":["Environment"]}`))
	if err != nil || !ok.OK {
		t.Fatalf("ok=%v err=%v", ok.OK, err)
	}
}

func TestNonAutoType(t *testing.T) {
	if _, err := Answer("essay", raw(`{}`), raw(`null`)); err == nil {
		t.Fatal("essay не должен автопроверяться")
	}
}
