package server

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// serveSubmissionMP3 — отдаёт голосовой ответ ученика файлом mp3 для скачивания.
// Исходники могут быть webm, ogg, m4a, wav: конвертируем ffmpeg на лету.
func (s *Server) serveSubmissionMP3(w http.ResponseWriter, r *http.Request, subID int64, mediaPath string) {
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	data, err := s.readUpload(ctx, mediaPath)
	if err != nil {
		writeErr(w, http.StatusNotFound, "аудио не найдено")
		return
	}
	ext := strings.ToLower(filepath.Ext(mediaPath))
	name := fmt.Sprintf("answer-%d.mp3", subID)
	w.Header().Set("Content-Disposition", "attachment; filename=\""+name+"\"")
	w.Header().Set("Cache-Control", "private, max-age=3600")

	if ext == ".mp3" {
		w.Header().Set("Content-Type", "audio/mpeg")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
		return
	}

	dir, err := os.MkdirTemp("", "vv-audio-*")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось подготовить аудио")
		return
	}
	defer os.RemoveAll(dir)
	in := filepath.Join(dir, "in"+ext)
	out := filepath.Join(dir, "out.mp3")
	if err := os.WriteFile(in, data, 0o600); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось подготовить аудио")
		return
	}
	cmd := exec.CommandContext(ctx, "ffmpeg", "-y", "-loglevel", "error", "-i", in, "-vn", "-codec:a", "libmp3lame", "-q:a", "4", out)
	if err := cmd.Run(); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сконвертировать аудио")
		return
	}
	mp3, err := os.ReadFile(out)
	if err != nil || len(mp3) == 0 {
		writeErr(w, http.StatusInternalServerError, "не удалось сконвертировать аудио")
		return
	}
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(mp3)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(mp3)
}
