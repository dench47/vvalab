// Одноразовая «магическая» ссылка из письма: переход по ней подтверждает, что
// почта своя, и сразу пускает ученика в его кабинет (как просили: линк = логин).
package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// EmailLoginTTL — сколько живёт ссылка из письма.
const EmailLoginTTL = 7 * 24 * time.Hour

// SignEmailLogin — токен ссылки для входа ученика: e1.<id>.<exp>.<sig>.
func SignEmailLogin(secret string, studentID int64, now time.Time) string {
	payload := fmt.Sprintf("e1.%d.%d", studentID, now.Add(EmailLoginTTL).Unix())
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// ParseEmailLogin — проверка токена: возвращает id ученика.
func ParseEmailLogin(secret, value string, now time.Time) (int64, bool) {
	parts := strings.Split(value, ".")
	if len(parts) != 4 || parts[0] != "e1" {
		return 0, false
	}
	id, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || id < 1 {
		return 0, false
	}
	exp, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || now.Unix() >= exp {
		return 0, false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strings.Join(parts[:3], ".")))
	want, err := base64.RawURLEncoding.DecodeString(parts[3])
	if err != nil || !hmac.Equal(want, mac.Sum(nil)) {
		return 0, false
	}
	return id, true
}
