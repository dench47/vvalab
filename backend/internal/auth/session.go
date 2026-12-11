// Сессия учителя: stateless-кука v1.<id>.<expiry>.<hmac-sha256>.
// Проверка подписи и срока — без похода в БД (учитель один и не удаляется).
package auth

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	CookieName = "valschool_teacher"
	SessionTTL = 30 * 24 * time.Hour
)

func SignSession(secret string, teacherID int64, now time.Time) string {
	payload := fmt.Sprintf("v1.%d.%d", teacherID, now.Add(SessionTTL).Unix())
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	return payload + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func ParseSession(secret, value string, now time.Time) (int64, bool) {
	parts := strings.Split(value, ".")
	if len(parts) != 4 || parts[0] != "v1" {
		return 0, false
	}
	teacherID, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || teacherID < 1 {
		return 0, false
	}
	expiry, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || now.Unix() >= expiry {
		return 0, false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strings.Join(parts[:3], ".")))
	want, err := base64.RawURLEncoding.DecodeString(parts[3])
	if err != nil || !hmac.Equal(want, mac.Sum(nil)) {
		return 0, false
	}
	return teacherID, true
}

type ctxKey struct{}

// TeacherID достаёт id учителя из контекста запроса (после requireAuth).
func TeacherID(ctx context.Context) (int64, bool) {
	id, ok := ctx.Value(ctxKey{}).(int64)
	return id, ok
}

// WithTeacherID кладёт id учителя в контекст (используется middleware).
func WithTeacherID(ctx context.Context, id int64) context.Context {
	return context.WithValue(ctx, ctxKey{}, id)
}
