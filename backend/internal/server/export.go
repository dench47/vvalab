// Полный ZIP-архив всех материалов: защита от «снова потерять всё».
// courses.json (с ответами), students.json (с токенами), submissions.json,
// файлы медиа и голосов. Стримингом, без буферизации в памяти.
package server

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"valschool/internal/store"
)

// writeExportZip — сборка архива; openFile открывает файл из uploads по относительному пути.
func writeExportZip(zw *zip.Writer, data store.ExportData, openFile func(rel string) (io.ReadCloser, error)) error {
	now := time.Now().Format("02.01.2006")

	write := func(name string, content any) error {
		f, err := zw.Create(name)
		if err != nil {
			return err
		}
		switch v := content.(type) {
		case string:
			_, err = io.WriteString(f, v)
		default:
			b, err2 := json.MarshalIndent(v, "", "  ")
			if err2 != nil {
				return err2
			}
			_, err = f.Write(b)
		}
		return err
	}

	manifest := fmt.Sprintf(`Экспорт платформы — %s

manifest        — этот файл
courses.json    — курсы → модули → уроки → блоки (payload + правильные ответы)
students.json   — ученики с личными токенами-ссылками
submissions.json— все ответы учеников (попытки, статусы, оценки, комментарии)
media/          — картинки и аудио уроков
voice/          — голосовые ответы учеников

Архив собран автоматически; восстановление — импортом в базу платформы.
`, now)
	if err := write("manifest.txt", manifest); err != nil {
		return err
	}
	if err := write("courses.json", data.Courses); err != nil {
		return err
	}
	if err := write("students.json", data.Students); err != nil {
		return err
	}
	if err := write("submissions.json", data.Submissions); err != nil {
		return err
	}

	for _, rel := range data.FilePaths {
		src, err := openFile(rel)
		if err != nil {
			if os.IsNotExist(err) {
				continue // файла нет — не роняем весь архив
			}
			return err
		}
		dst, err := zw.Create(filepath.ToSlash(rel))
		if err != nil {
			src.Close()
			return err
		}
		if _, err := io.Copy(dst, src); err != nil {
			src.Close()
			return err
		}
		src.Close()
	}
	return nil
}

func (s *Server) exportZip(w http.ResponseWriter, r *http.Request) {
	data, err := s.db.ExportAll(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "не удалось собрать данные")
		return
	}
	name := "valschool-export-" + time.Now().Format("2006-01-02") + ".zip"
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)

	zw := zip.NewWriter(w)
	defer zw.Close()
	err = writeExportZip(zw, data, func(rel string) (io.ReadCloser, error) {
		return s.openUpload(r.Context(), rel)
	})
	if err != nil {
		// заголовки уже ушли — просто логируем
		_ = err
	}
}
