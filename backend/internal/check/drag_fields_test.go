package check

import (
	"encoding/json"
	"testing"
)

func TestWordImageFields(t *testing.T) {
	student := []int{-1, 1, -1, 8, -1, 0, -1, -1, -1}
	correct := []int{3, 1, 6, 8, 4, 0, 5, 2, 7}
	fields := wordImageFields(student, correct)
	t.Logf("fields=%v", fields)
	if len(fields) != 9 || !fields[0] || !fields[1] {
		t.Fatalf("ожидали верные 0 и 1, получили %v", fields)
	}
	res, err := Answer("drag_word_image", json.RawMessage(`[-1,1,-1,8,-1,0,-1,-1,-1]`), json.RawMessage(`{"map":[3,1,6,8,4,0,5,2,7]}`))
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("ok=%v fields=%v", res.OK, res.Fields)
	if len(res.Fields) != 9 || !res.Fields[0] || !res.Fields[1] {
		t.Fatalf("Answer: ожидали поля 0 и 1 верными, получили %v", res.Fields)
	}
}
