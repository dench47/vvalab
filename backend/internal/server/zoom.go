package server

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"valschool/internal/store"
)

// Zoom-встречи: отдельная ссылка на каждый урок, без встраивания в сайт.
// Server-to-Server OAuth: токен получаем по Account ID + Client ID/Secret.

type zoomTokenResponse struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	ExpiresIn   int    `json:"expires_in"`
}

type zoomMeetingResponse struct {
	ID       int64  `json:"id"`
	JoinURL  string `json:"join_url"`
	StartURL string `json:"start_url"`
	Password string `json:"password"`
}

func (s *Server) zoomReady() bool {
	return s.cfg.ZoomAccountID != "" && s.cfg.ZoomClientID != "" &&
		s.cfg.ZoomClientSecret != "" && s.cfg.ZoomHostEmail != ""
}

func (s *Server) zoomAccessToken(ctx context.Context) (string, error) {
	endpoint := "https://zoom.us/oauth/token?grant_type=account_credentials&account_id=" + url.QueryEscape(s.cfg.ZoomAccountID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, nil)
	if err != nil {
		return "", err
	}
	req.SetBasicAuth(s.cfg.ZoomClientID, s.cfg.ZoomClientSecret)

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("Zoom token: %s: %s", resp.Status, strings.TrimSpace(string(body)))
	}
	var tok zoomTokenResponse
	if err := json.Unmarshal(body, &tok); err != nil {
		return "", err
	}
	if tok.AccessToken == "" {
		return "", fmt.Errorf("Zoom token: пустой access_token")
	}
	return tok.AccessToken, nil
}

func (s *Server) createZoomMeeting(ctx context.Context, topic string) (*zoomMeetingResponse, error) {
	token, err := s.zoomAccessToken(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(topic) == "" {
		topic = "Урок VVLab"
	}
	start := time.Now().UTC().Add(time.Minute).Format("2006-01-02T15:04:05Z")
	payload := map[string]any{
		"topic":      topic,
		"type":       2,
		"start_time": start,
		"duration":   120,
		"timezone":   "Europe/Moscow",
		"settings": map[string]any{
			"join_before_host":   true,
			"waiting_room":       false,
			"mute_upon_entry":    true,
			"participant_video":  true,
			"host_video":         true,
			"approval_type":      2,
			"audio":              "both",
			"auto_recording":     "none",
			"jbh_time":           0,
		},
	}
	raw, _ := json.Marshal(payload)
	endpoint := "https://api.zoom.us/v2/users/" + url.PathEscape(s.cfg.ZoomHostEmail) + "/meetings"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("Zoom meeting: %s: %s", resp.Status, strings.TrimSpace(string(body)))
	}
	var m zoomMeetingResponse
	if err := json.Unmarshal(body, &m); err != nil {
		return nil, err
	}
	if m.JoinURL == "" {
		return nil, fmt.Errorf("Zoom meeting: нет join_url")
	}
	return &m, nil
}

func (s *Server) getLessonZoom(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	u, err := s.db.LessonZoomURL(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить ссылку Zoom")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"joinUrl": u})
}

func (s *Server) createLessonZoom(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	if !s.zoomReady() {
		writeErr(w, http.StatusServiceUnavailable, "Zoom не настроен на сервере")
		return
	}
	if u, err := s.db.LessonZoomURL(r.Context(), id); err == nil && u != "" {
		writeJSON(w, http.StatusOK, map[string]string{"joinUrl": u})
		return
	}
	lesson, err := s.db.GetLesson(r.Context(), id)
	if err != nil || lesson == nil {
		writeErr(w, http.StatusNotFound, "урок не найден")
		return
	}
	meeting, err := s.createZoomMeeting(r.Context(), lesson.Title)
	if err != nil {
		writeErr(w, http.StatusBadGateway, "не удалось создать встречу Zoom")
		return
	}
	if err := s.db.SaveLessonZoom(r.Context(), id, fmt.Sprint(meeting.ID), meeting.JoinURL, fmt.Sprint(meeting.ID), meeting.Password); err != nil {
		writeErr(w, http.StatusInternalServerError, "встреча создана, но ссылка не сохранилась")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"joinUrl": meeting.JoinURL})
}

type zoomSDKInfo struct {
	SDKKey        string `json:"sdkKey"`
	Signature     string `json:"signature"`
	MeetingNumber string `json:"meetingNumber"`
	Password      string `json:"password"`
	Role          int    `json:"role"`
	ZAK           string `json:"zak,omitempty"`
	ZAKError      string `json:"zakError,omitempty"`
}

func zoomSDKJWT(sdkKey, secret, meetingNumber string, role int) string {
	now := time.Now().Unix()
	header := map[string]any{"alg": "HS256", "typ": "JWT"}
	payload := map[string]any{
		"appKey": sdkKey, "mn": meetingNumber, "role": role,
		"iat": now - 30, "exp": now + 60*60*2, "tokenExp": now + 60*60*2,
	}
	hb, _ := json.Marshal(header)
	pb, _ := json.Marshal(payload)
	enc := base64.RawURLEncoding
	unsigned := enc.EncodeToString(hb) + "." + enc.EncodeToString(pb)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(unsigned))
	return unsigned + "." + enc.EncodeToString(mac.Sum(nil))
}

func (s *Server) zoomZAKToken(ctx context.Context) (string, error) {
	if !s.zoomReady() {
		return "", fmt.Errorf("Zoom не настроен")
	}
	token, err := s.zoomAccessToken(ctx)
	if err != nil {
		return "", err
	}
	endpoint := "https://api.zoom.us/v2/users/" + url.PathEscape(s.cfg.ZoomHostEmail) + "/token?type=zak"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("Zoom ZAK: %s: %s", resp.Status, strings.TrimSpace(string(body)))
	}
	var out struct{ Token string `json:"token"` }
	if err := json.Unmarshal(body, &out); err != nil {
		return "", err
	}
	return out.Token, nil
}

func (s *Server) zoomSDKForLesson(ctx context.Context, lessonID int64, role int) (*zoomSDKInfo, error) {
	if s.cfg.ZoomSDKClientID == "" || s.cfg.ZoomSDKClientSecret == "" {
		return nil, nil
	}
	z, err := s.db.GetLessonZoom(ctx, lessonID)
	if err != nil || z == nil {
		return nil, err
	}
	info := &zoomSDKInfo{
		SDKKey:        s.cfg.ZoomSDKClientID,
		Signature:     zoomSDKJWT(s.cfg.ZoomSDKClientID, s.cfg.ZoomSDKClientSecret, z.MeetingNumber, role),
		MeetingNumber: z.MeetingNumber,
		Password:      z.Password,
		Role:          role,
	}
	if role == 1 {
		if zak, err := s.zoomZAKToken(ctx); err != nil {
			info.ZAKError = err.Error()
		} else {
			info.ZAK = zak
		}
	}
	return info, nil
}

func (s *Server) getLessonZoomSDK(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(r, "id")
	if !ok {
		writeErr(w, http.StatusBadRequest, "кривой id")
		return
	}
	info, err := s.zoomSDKForLesson(r.Context(), id, 1)
	if err != nil {
		writeErr(w, http.StatusBadGateway, "не удалось подготовить Zoom SDK")
		return
	}
	if info == nil {
		writeErr(w, http.StatusNotFound, "Zoom SDK не настроен или встреча не создана")
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func (s *Server) attachZoomSDK(ctx context.Context, room *store.ClassRoom, role int) {
	if room == nil || room.Lesson == nil {
		return
	}
	info, err := s.zoomSDKForLesson(ctx, room.Lesson.ID, role)
	if err != nil || info == nil {
		return
	}
	raw, err := json.Marshal(info)
	if err == nil {
		room.ZoomSDK = raw
	}
}
