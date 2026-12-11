package auth

import (
	"strings"
	"testing"
)

func TestHashVerify(t *testing.T) {
	hash, err := HashPassword("s3cret-пароль")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(hash, "pbkdf2$sha256$600000$") {
		t.Fatalf("формат хеша: %q", hash[:30])
	}
	ok, err := VerifyPassword("s3cret-пароль", hash)
	if err != nil || !ok {
		t.Fatalf("верный пароль не прошёл: ok=%v err=%v", ok, err)
	}
	ok, err = VerifyPassword("другой", hash)
	if err != nil || ok {
		t.Fatalf("неверный пароль прошёл: ok=%v err=%v", ok, err)
	}
}

func TestVerifyBadFormat(t *testing.T) {
	cases := []string{"", "plain", "pbkdf2$sha256", "md5$x$1$a$b", "pbkdf2$sha256$abc$a$b", "pbkdf2$sha256$0$QQ$QQ"}
	for _, c := range cases {
		if ok, err := VerifyPassword("x", c); ok || err == nil {
			t.Fatalf("кривой хеш %q должен давать ошибку: ok=%v err=%v", c, ok, err)
		}
	}
}

func TestHashSaltUnique(t *testing.T) {
	h1, _ := HashPassword("одинаковый")
	h2, _ := HashPassword("одинаковый")
	if h1 == h2 {
		t.Fatal("соль не случайная: два хеша совпали")
	}
}
