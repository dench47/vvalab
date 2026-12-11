package server

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"valschool/internal/auth"
	"valschool/internal/config"
)

func testServer() *Server {
	return &Server{cfg: config.Config{SessionSecret: "тест-секрет"}}
}

func TestRequireAuthNoCookie(t *testing.T) {
	s := testServer()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	s.requireAuth(func(w http.ResponseWriter, _ *http.Request) {
		t.Fatal("пустило без куки")
	})(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("код=%d, хотим 401", rec.Code)
	}
}

func TestRequireAuthValidCookie(t *testing.T) {
	s := testServer()
	v := auth.SignSession("тест-секрет", 3, time.Now())
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: v})
	called := false
	s.requireAuth(func(_ http.ResponseWriter, r *http.Request) {
		called = true
		if id, ok := auth.TeacherID(r.Context()); !ok || id != 3 {
			t.Fatalf("id из контекста=%d ok=%v", id, ok)
		}
	})(rec, req)
	if !called || rec.Code != http.StatusOK {
		t.Fatalf("вызов=%v код=%d", called, rec.Code)
	}
}

func TestRequireAuthBadCookie(t *testing.T) {
	s := testServer()
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.AddCookie(&http.Cookie{Name: auth.CookieName, Value: "v1.3.1.AAAA"})
	s.requireAuth(func(w http.ResponseWriter, _ *http.Request) {
		t.Fatal("пустило с битой кукой")
	})(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("код=%d, хотим 401", rec.Code)
	}
}
