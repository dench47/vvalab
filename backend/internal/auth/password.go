// Пароль учителя: pbkdf2-hmac-sha256 (stdlib Go 1.24+).
// Формат хеша: pbkdf2$sha256$<iters>$<salt_b64url>$<dk_b64url>.
package auth

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

const (
	pbkdf2Iters  = 600_000 // OWASP-2023 для pbkdf2-hmac-sha256; логин редкий
	pbkdf2KeyLen = 32
	saltLen      = 16
)

func HashPassword(password string) (string, error) {
	salt := make([]byte, saltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	dk, err := pbkdf2.Key(sha256.New, password, salt, pbkdf2Iters, pbkdf2KeyLen)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("pbkdf2$sha256$%d$%s$%s",
		pbkdf2Iters,
		base64.RawURLEncoding.EncodeToString(salt),
		base64.RawURLEncoding.EncodeToString(dk)), nil
}

func VerifyPassword(password, encoded string) (bool, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 5 || parts[0] != "pbkdf2" || parts[1] != "sha256" {
		return false, errors.New("неизвестный формат хеша")
	}
	iters, err := strconv.Atoi(parts[2])
	if err != nil || iters < 1 || iters > 10_000_000 {
		return false, errors.New("кривое число итераций")
	}
	salt, err := base64.RawURLEncoding.DecodeString(parts[3])
	if err != nil {
		return false, err
	}
	want, err := base64.RawURLEncoding.DecodeString(parts[4])
	if err != nil {
		return false, err
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, iters, len(want))
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}
