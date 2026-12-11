package mail

import (
	"os"
	"testing"
)

// Проверяем только логику без сети: невалидные адреса и отключённая проверка.
func TestVerifyRecipientBadAddress(t *testing.T) {
	c := New(Config{Verify: true})
	for _, addr := range []string{"", "без-собаки", "хвост@", " @vvalab.com"} {
		if got := c.VerifyRecipient(addr); got != VerifyMissing {
			t.Fatalf("адрес %q должен считаться нерабочим, получили %v", addr, got)
		}
	}
}

func TestVerifyDisabled(t *testing.T) {
	c := New(Config{Verify: false})
	if got := c.VerifyRecipient("valeria@vvalab.com"); got != VerifyUnknown {
		t.Fatalf("при выключенной проверке ждали Unknown, получили %v", got)
	}
}

// Реальная проверка через MX — только по запросу (SMTP_VERIFY_LIVE=1),
// чтобы обычный прогон тестов не ходил в сеть.
func TestVerifyLive(t *testing.T) {
	if testing.Short() {
		t.Skip("short")
	}
	if env := lookupEnv("SMTP_VERIFY_LIVE"); env != "1" {
		t.Skip("SMTP_VERIFY_LIVE не задан")
	}
	c := New(Config{From: "valeria@vvalab.com", Host: "smtp.beget.com", Verify: true})
	if got := c.VerifyRecipient("valeria@vvalab.com"); got != VerifyExists {
		t.Fatalf("существующий ящик не подтвердился: %v", got)
	}
	if got := c.VerifyRecipient("pass-test@vvalab.com"); got != VerifyMissing {
		t.Fatalf("несуществующий ящик не отсеялся: %v", got)
	}
}

func lookupEnv(k string) string { return os.Getenv(k) }

