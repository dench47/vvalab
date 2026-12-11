// Личный словарь: слова из урока, переводы, тренировка.
package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"

	"valschool/internal/ai"
	"valschool/internal/auth"
)

func (s *Server) routeDictionary(r chi.Router) {
	r.Route("/dictionary", func(r chi.Router) {
		r.Get("/", s.teacherDictionaryList)
		r.Post("/", s.teacherDictionaryAdd)
		r.Patch("/{id}", s.teacherDictionaryUpdate)
		r.Delete("/{id}", s.teacherDictionaryDelete)
		r.Get("/translate", s.dictionaryTranslate)
	})
}

// Словарь конкретного ученика глазами учителя: каждый ученик — свой словарь.
func (s *Server) routeStudentDictionary(r chi.Router) {
	r.Route("/students/{id}/dictionary", func(r chi.Router) {
		r.Get("/", s.teacherStudentDictionaryList)
		r.Post("/", s.teacherStudentDictionaryAdd)
		r.Patch("/{dictId}", s.teacherStudentDictionaryUpdate)
		r.Delete("/{dictId}", s.teacherStudentDictionaryDelete)
		r.Get("/translate", s.dictionaryTranslate)
	})
}

func (s *Server) teacherStudentDictionaryList(w http.ResponseWriter, r *http.Request) {
	sid, ok := pathID(r, "id")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	if st, err := s.db.StudentByID(r.Context(), sid); err != nil || st == nil {
		writeErr(w, http.StatusNotFound, "ученик не найден"); return
	}
	s.dictionaryList(w, r, "student", sid)
}

func (s *Server) teacherStudentDictionaryAdd(w http.ResponseWriter, r *http.Request) {
	sid, ok := pathID(r, "id")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	if st, err := s.db.StudentByID(r.Context(), sid); err != nil || st == nil {
		writeErr(w, http.StatusNotFound, "ученик не найден"); return
	}
	s.dictionaryAdd(w, r, "student", sid)
}

func (s *Server) teacherStudentDictionaryUpdate(w http.ResponseWriter, r *http.Request) {
	sid, ok := pathID(r, "id")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	s.dictionaryUpdateByStudent(w, r, sid)
}

func (s *Server) teacherStudentDictionaryDelete(w http.ResponseWriter, r *http.Request) {
	sid, ok := pathID(r, "id")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	s.dictionaryDeleteByStudent(w, r, sid)
}

func (s *Server) teacherDictionaryList(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	s.dictionaryList(w, r, "teacher", tid)
}

func (s *Server) teacherDictionaryAdd(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	s.dictionaryAdd(w, r, "teacher", tid)
}

func (s *Server) teacherDictionaryUpdate(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	s.dictionaryUpdate(w, r, "teacher", tid)
}

func (s *Server) teacherDictionaryDelete(w http.ResponseWriter, r *http.Request) {
	tid, _ := auth.TeacherID(r.Context())
	s.dictionaryDelete(w, r, "teacher", tid)
}

func (s *Server) studentDictionaryList(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil { return }
	s.dictionaryList(w, r, "student", st.ID)
}

func (s *Server) studentDictionaryAdd(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil { return }
	s.dictionaryAdd(w, r, "student", st.ID)
}

func (s *Server) studentDictionaryUpdate(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil { return }
	s.dictionaryUpdate(w, r, "student", st.ID)
}

func (s *Server) studentDictionaryDelete(w http.ResponseWriter, r *http.Request) {
	st := s.student(w, r)
	if st == nil { return }
	s.dictionaryDelete(w, r, "student", st.ID)
}

func (s *Server) dictionaryList(w http.ResponseWriter, r *http.Request, ownerType string, ownerID int64) {
	list, err := s.db.ListDictionary(r.Context(), ownerType, ownerID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось загрузить словарь")
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) dictionaryAdd(w http.ResponseWriter, r *http.Request, ownerType string, ownerID int64) {
	var req struct {
		Word        string `json:"word"`
		Translation string `json:"translation"`
	}
	if !decodeJSON(w, r, &req) { return }
	req.Word = strings.TrimSpace(req.Word)
	req.Translation = strings.TrimSpace(req.Translation)
	if req.Word == "" || len([]rune(req.Word)) > 100 || req.Translation == "" || len([]rune(req.Translation)) > 200 {
		writeErr(w, http.StatusBadRequest, "нужно слово и перевод")
		return
	}
	exists, err := s.db.DictionaryWordExists(r.Context(), ownerType, ownerID, req.Word)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось проверить словарь")
		return
	}
	if exists {
		// дедуп по слову: второй вариант перевода не создаёт дубль
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "Слово уже добавлено",
			"code":  "duplicate",
		})
		return
	}
	item, err := s.db.AddDictionaryWord(r.Context(), ownerType, ownerID, req.Word, req.Translation)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось добавить слово")
		return
	}
	writeJSON(w, http.StatusCreated, item)
}

func (s *Server) dictionaryUpdateByStudent(w http.ResponseWriter, r *http.Request, studentID int64) {
	id, ok := pathID(r, "dictId")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	var req struct {
		Translation string `json:"translation"`
		Status      string `json:"status"`
	}
	if !decodeJSON(w, r, &req) { return }
	item, err := s.db.UpdateDictionaryWord(r.Context(), "student", studentID, id, strings.TrimSpace(req.Translation), strings.TrimSpace(req.Status))
	if err != nil { writeErr(w, http.StatusNotFound, "слово не найдено"); return }
	writeJSON(w, http.StatusOK, item)
}

func (s *Server) dictionaryDeleteByStudent(w http.ResponseWriter, r *http.Request, studentID int64) {
	id, ok := pathID(r, "dictId")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	if err := s.db.DeleteDictionaryWord(r.Context(), "student", studentID, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить слово"); return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) dictionaryUpdate(w http.ResponseWriter, r *http.Request, ownerType string, ownerID int64) {
	id, ok := pathID(r, "id")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	var req struct {
		Translation string `json:"translation"`
		Status      string `json:"status"`
	}
	if !decodeJSON(w, r, &req) { return }
	item, err := s.db.UpdateDictionaryWord(r.Context(), ownerType, ownerID, id, strings.TrimSpace(req.Translation), strings.TrimSpace(req.Status))
	if err != nil {
		writeErr(w, http.StatusNotFound, "слово не найдено")
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (s *Server) dictionaryDelete(w http.ResponseWriter, r *http.Request, ownerType string, ownerID int64) {
	id, ok := pathID(r, "id")
	if !ok { writeErr(w, http.StatusBadRequest, "кривой id"); return }
	if err := s.db.DeleteDictionaryWord(r.Context(), ownerType, ownerID, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось удалить слово")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// dictionaryTranslate — варианты перевода слова (MyMemory, кеш в памяти).
// Наружу уходит только само слово; ПДн нет.
var dictCache = struct {
	sync.Mutex
	m map[string]dictCacheItem
}{m: map[string]dictCacheItem{}}

type dictCacheItem struct {
	translations []string
	at           time.Time
}

func (s *Server) dictionaryTranslate(w http.ResponseWriter, r *http.Request) {
	word := strings.TrimSpace(strings.ToLower(r.URL.Query().Get("word")))
	if word == "" || len([]rune(word)) > 80 {
		writeErr(w, http.StatusBadRequest, "кривое слово")
		return
	}
	dictCache.Lock()
	cached, ok := dictCache.m[word]
	dictCache.Unlock()
	if ok && time.Since(cached.at) < 24*time.Hour {
		writeJSON(w, http.StatusOK, map[string]any{"word": word, "translations": cached.translations})
		return
	}
	translations := s.translateWordAI(r, word)
	if len(translations) == 0 {
		translations = fetchTranslations(word)
	}
	dictCache.Lock()
	if len(dictCache.m) > 5000 { dictCache.m = map[string]dictCacheItem{} }
	dictCache.m[word] = dictCacheItem{translations: translations, at: time.Now()}
	dictCache.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{"word": word, "translations": translations})
}

// translateWordAI — качественные варианты перевода через DeepSeek.
// Наружу уходит только слово (без имён и ответов учеников).
func (s *Server) translateWordAI(r *http.Request, word string) []string {
	if s.ai == nil || !s.ai.Enabled() {
		return nil
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	system := `Ты — англо-русский словарь. Переведи ОДНО английское слово на русский.
Верни ТОЛЬКО валидный JSON без пояснений и markdown: {"translations":["вариант1","вариант2"]}.
1–4 кратких самых употребительных перевода, без пояснений в скобках, без транслитерации.`
	out, err := s.ai.Chat(ctx, system, []ai.ChatMsg{{Role: "user", Content: word}})
	if err != nil {
		return nil
	}
	out = strings.TrimSpace(out)
	out = strings.TrimPrefix(out, "```json")
	out = strings.TrimPrefix(out, "```")
	out = strings.TrimSuffix(out, "```")
	i, j := strings.Index(out, "{"), strings.LastIndex(out, "}")
	if i < 0 || j <= i {
		return nil
	}
	var parsed struct {
		Translations []string `json:"translations"`
	}
	if json.Unmarshal([]byte(out[i:j+1]), &parsed) != nil {
		return nil
	}
	seen := map[string]bool{}
	list := []string{}
	for _, t := range parsed.Translations {
		t = strings.TrimSpace(t)
		if t == "" || len([]rune(t)) > 80 {
			continue
		}
		key := strings.ToLower(t)
		if seen[key] {
			continue
		}
		seen[key] = true
		list = append(list, t)
		if len(list) >= 4 {
			break
		}
	}
	return list
}

func fetchTranslations(word string) []string {
	u := "https://api.mymemory.translated.net/get?q=" + url.QueryEscape(word) + "&langpair=en%7Cru"
	client := &http.Client{Timeout: 4 * time.Second}
	resp, err := client.Get(u)
	if err != nil { return []string{} }
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var out struct {
		ResponseData struct {
			TranslatedText string `json:"translatedText"`
		} `json:"responseData"`
		Matches []struct {
			Translation string `json:"translation"`
		} `json:"matches"`
	}
	if json.Unmarshal(raw, &out) != nil { return []string{} }
	seen := map[string]bool{}
	outList := []string{}
	add := func(t string) {
		t = strings.TrimSpace(strings.Trim(t, ".,;:!?()[]\"'«»"))
		if t == "" || strings.EqualFold(t, word) { return }
		key := strings.ToLower(t)
		if seen[key] { return }
		seen[key] = true
		outList = append(outList, t)
	}
	add(out.ResponseData.TranslatedText)
	for _, m := range out.Matches { add(m.Translation); if len(outList) >= 4 { break } }
	if len(outList) > 4 { outList = outList[:4] }
	return outList
}

var _ = fmt.Sprintf
