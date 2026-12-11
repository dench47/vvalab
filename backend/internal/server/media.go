// Медиа уроков: upload картинок/аудио от учителя и публичная раздача /media/*.
// Голосовые ответы учеников — не здесь: они в uploads/voice и раздаются
// только авторизованному учителю (см. reviews.go).
package server

import (
	"crypto/rand"
	"encoding/hex"
	"io"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
)

const maxMediaSize = 64 << 20 // 64 МБ: в книгах встречаются длинные WAV-дорожки

// расширение → (kind, сниф-проверка первых байт обязательна для картинок)
var mediaExts = map[string]string{
	".jpg": "image", ".jpeg": "image", ".png": "image", ".webp": "image", ".gif": "image",
	".mp3": "audio", ".wav": "audio", ".ogg": "audio", ".oga": "audio",
	".webm": "audio", ".m4a": "audio",
}

func (s *Server) routeMedia(r chi.Router) {
	r.Post("/media", s.uploadMedia)
}

func (s *Server) uploadMedia(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxMediaSize+(1<<20))
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не понял файл")
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	kind, ok := mediaExts[ext]
	if !ok {
		writeErr(w, http.StatusBadRequest, "такой формат не поддерживается (jpg, png, webp, gif, mp3, wav, ogg, webm, m4a)")
		return
	}
	data, err := io.ReadAll(file)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "не смог прочитать файл")
		return
	}
	if len(data) == 0 {
		writeErr(w, http.StatusBadRequest, "файл пустой")
		return
	}
	if len(data) > maxMediaSize {
		writeErr(w, http.StatusRequestEntityTooLarge, "файл больше 64 МБ")
		return
	}
	if kind == "image" && !strings.HasPrefix(http.DetectContentType(data), "image/") {
		writeErr(w, http.StatusBadRequest, "это не похоже на картинку")
		return
	}

	name, err := randHex(16)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить файл")
		return
	}
	name += ext
	if err := s.saveUpload(r.Context(), "media", name, data); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось сохранить файл")
		return
	}

	orig := filepath.Base(header.Filename)
	m, err := s.db.CreateMedia(r.Context(), kind, "media/"+name, orig, int64(len(data)))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось записать в базу")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"id": m.ID, "kind": m.Kind, "url": "/" + m.Path, "origName": m.OrigName,
	})
}

// mediaRoutes — публичная раздача файлов из uploads/media (без листинга каталогов).
func (s *Server) mediaFileServer(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	if strings.Contains(path, "..") || strings.HasSuffix(path, "/") {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable") // имена уникальны
	if s.blob != nil {
		http.Redirect(w, r, s.blob.PublicURL("media/"+filepath.Base(path)), http.StatusFound)
		return
	}
	http.ServeFile(w, r, filepath.Join(s.cfg.UploadsDir, "media", filepath.Base(path)))
}

func (s *Server) mountMedia(r chi.Router) {
	r.Get("/media/*", s.mediaFileServer)
}

func randHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}
