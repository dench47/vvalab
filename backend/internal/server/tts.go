// Озвучка словаря: серверный TTS с кэшем на диск.
// edge-tts — основной движок; Piper — офлайн-фолбэк, если задан PIPER_MODEL.
package server

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

var ttsVoices = map[string]string{
	"en": "en-US-JennyNeural",
	"de": "de-DE-KatjaNeural",
	"ru": "ru-RU-SvetlanaNeural",
}

var ttsAllowedVoices = map[string]bool{
	"en-US-JennyNeural":    true,
	"en-GB-SoniaNeural":    true,
	"en-US-GuyNeural":      true,
	"de-DE-KatjaNeural":    true,
	"ru-RU-SvetlanaNeural": true,
}

func (s *Server) tts(w http.ResponseWriter, r *http.Request) {
	word := strings.TrimSpace(r.URL.Query().Get("word"))
	lang := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("lang")))
	if lang == "" {
		lang = "en"
	}
	if lang != "en" && lang != "de" && lang != "ru" {
		writeErr(w, http.StatusBadRequest, "язык: en, de или ru")
		return
	}
	if word == "" || len([]rune(word)) > 200 {
		writeErr(w, http.StatusBadRequest, "слово: от 1 до 200 символов")
		return
	}
	if !allowByRate(r.RemoteAddr, 300) {
		writeErr(w, http.StatusTooManyRequests, "слишком часто")
		return
	}
	voice := ttsVoices[lang]
	if v := strings.TrimSpace(r.URL.Query().Get("voice")); v != "" {
		if !ttsAllowedVoices[v] {
			writeErr(w, http.StatusBadRequest, "неизвестный голос")
			return
		}
		voice = v
	}

	sum := sha256.Sum256([]byte(word + "|" + voice))
	name := hex.EncodeToString(sum[:]) + ".mp3"
	if s.blob != nil {
		ctxS3, cancelS3 := context.WithTimeout(r.Context(), 5*time.Second)
		ok, _ := s.blob.Exists(ctxS3, "tts/"+name)
		cancelS3()
		if ok {
			http.Redirect(w, r, s.blob.PublicURL("tts/"+name), http.StatusFound)
			return
		}
	}
	dir := filepath.Join(s.cfg.UploadsDir, "tts")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось создать кэш озвучки")
		return
	}
	path := filepath.Join(dir, name)
	if st, err := os.Stat(path); err == nil && st.Size() > 0 {
		if s.blob != nil {
			data, readErr := os.ReadFile(path)
			if readErr == nil && s.blob.Put(r.Context(), "tts/"+name, data) == nil {
				http.Redirect(w, r, s.blob.PublicURL("tts/"+name), http.StatusFound)
				return
			}
		}
		serveTTS(w, r, path)
		return
	}

	tmp, err := os.CreateTemp(dir, "synth-*.mp3")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось подготовить озвучку")
		return
	}
	tmpPath := tmp.Name()
	tmp.Close()
	_ = os.Remove(tmpPath)
	defer os.Remove(tmpPath)

	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	if err := synthEdge(ctx, word, voice, tmpPath); err != nil {
		// Офлайн-фолбэк: piper + ffmpeg. Включается только при наличии модели.
		ctx2, cancel2 := context.WithTimeout(r.Context(), 10*time.Second)
		defer cancel2()
		if err2 := synthPiper(ctx2, word, tmpPath); err2 != nil {
			writeErr(w, http.StatusServiceUnavailable, "озвучка временно недоступна")
			return
		}
	}
	if st, err := os.Stat(tmpPath); err != nil || st.Size() == 0 {
		writeErr(w, http.StatusServiceUnavailable, "озвучка не создалась")
		return
	}
	if s.blob != nil {
		data, readErr := os.ReadFile(tmpPath)
		if readErr == nil && s.blob.Put(r.Context(), "tts/"+name, data) == nil {
			http.Redirect(w, r, s.blob.PublicURL("tts/"+name), http.StatusFound)
			return
		}
	}
	if err := os.Rename(tmpPath, path); err != nil {
		// Параллельный запрос мог уже создать тот же файл.
		if _, statErr := os.Stat(path); statErr != nil {
			writeErr(w, http.StatusInternalServerError, "не удалось сохранить озвучку")
			return
		}
	}
	serveTTS(w, r, path)
}

func serveTTS(w http.ResponseWriter, r *http.Request, path string) {
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeFile(w, r, path)
}

func synthEdge(ctx context.Context, word, voice, out string) error {
	python := os.Getenv("TTS_PYTHON")
	if python == "" {
		python = "python3"
	}
	err := runEdge(ctx, python, word, voice, out)
	if err != nil && python == "python3" {
		// В некоторых окружениях бинарь называется python.
		if err2 := runEdge(ctx, "python", word, voice, out); err2 == nil {
			return nil
		}
	}
	return err
}

func runEdge(ctx context.Context, python, word, voice, out string) error {
	cmd := exec.CommandContext(ctx, python, "-m", "edge_tts", "--voice", voice, "--text", word, "--write-media", out)
	if b, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("edge-tts: %v: %s", err, strings.TrimSpace(string(b)))
	}
	return nil
}

func synthPiper(ctx context.Context, word, out string) error {
	model := strings.TrimSpace(os.Getenv("PIPER_MODEL"))
	if model == "" {
		return fmt.Errorf("piper model не задан")
	}
	bin := os.Getenv("PIPER_BIN")
	if bin == "" {
		bin = "piper"
	}
	wav := strings.TrimSuffix(out, ".mp3") + ".wav"
	defer os.Remove(wav)
	cmd := exec.CommandContext(ctx, bin, "--model", model, "--output_file", wav)
	cmd.Stdin = strings.NewReader(word)
	if b, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("piper: %v: %s", err, strings.TrimSpace(string(b)))
	}
	ff := exec.CommandContext(ctx, "ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-codec:a", "libmp3lame", "-qscale:a", "2", out)
	if b, err := ff.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg: %v: %s", err, strings.TrimSpace(string(b)))
	}
	return nil
}
