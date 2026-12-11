package auth

import (
	"strings"
	"testing"
	"time"
)

var now = time.Date(2026, 10, 12, 12, 0, 0, 0, time.UTC)

func TestSessionRoundtrip(t *testing.T) {
	v := SignSession("секрет", 7, now)
	id, ok := ParseSession("секрет", v, now.Add(time.Minute))
	if !ok || id != 7 {
		t.Fatalf("id=%d ok=%v", id, ok)
	}
}

func TestSessionExpired(t *testing.T) {
	v := SignSession("секрет", 7, now)
	if _, ok := ParseSession("секрет", v, now.Add(SessionTTL+time.Second)); ok {
		t.Fatal("протухшая сессия прошла")
	}
}

func TestSessionTampered(t *testing.T) {
	v := SignSession("секрет", 7, now)
	// подмена id с сохранением структуры
	tampered := strings.Replace(v, "v1.7.", "v1.999.", 1)
	if _, ok := ParseSession("секрет", tampered, now); ok {
		t.Fatal("подменённый id прошёл")
	}
	// чужой секрет
	if _, ok := ParseSession("другой-секрет", v, now); ok {
		t.Fatal("чужой секрет прошёл")
	}
	// мусор
	for _, bad := range []string{"", "v1.7.9999999.AAAA", "v2.7.9999999.x"} {
		if _, ok := ParseSession("секрет", bad, now); ok {
			t.Fatalf("мусорная кука %q прошла", bad)
		}
	}
}
