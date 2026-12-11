package store

import (
	"regexp"
	"testing"
)

func TestNewToken(t *testing.T) {
	seen := map[string]bool{}
	re := regexp.MustCompile(`^[A-Za-z0-9_-]{24}$`)
	for i := 0; i < 100; i++ {
		token, err := NewToken()
		if err != nil {
			t.Fatal(err)
		}
		if !re.MatchString(token) {
			t.Fatalf("кривой формат токена: %q", token)
		}
		if seen[token] {
			t.Fatal("токен повторился")
		}
		seen[token] = true
	}
}
