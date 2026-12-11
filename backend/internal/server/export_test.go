package server

import (
	"archive/zip"
	"bytes"
	"io"
	"io/fs"
	"os"
	"strings"
	"testing"

	"valschool/internal/store"
)

func TestWriteExportZip(t *testing.T) {
	data := store.ExportData{
		Courses: []store.CourseTree{{
			Course: store.Course{ID: 1, Title: "ЕГЭ"},
			Modules: []store.ModuleTree{{
				Module: store.Module{ID: 2, Title: "Грамматика"},
				Lessons: []store.Lesson{{ID: 3, Title: "Past Simple", Published: true}},
			}},
		}},
		Students:    []store.Student{{ID: 1, Name: "Маша", Token: "tok123"}},
		Submissions: []store.Submission{{ID: 9, StudentID: 1, LessonID: 3, BlockID: 5, Status: "auto_ok"}},
		FilePaths:   []string{"media/abc.png", "voice/1/x.webm", "media/gone.png"},
	}
	files := map[string]string{
		"media/abc.png":   "PNGDATA",
		"voice/1/x.webm": "VOICEDATA",
	}

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	err := writeExportZip(zw, data, func(rel string) (io.ReadCloser, error) {
		content, ok := files[rel]
		if !ok {
			return nil, &fs.PathError{Op: "open", Path: rel, Err: os.ErrNotExist}
		}
		return io.NopCloser(strings.NewReader(content)), nil
	})
	if err != nil {
		t.Fatal(err)
	}
	zw.Close()

	r, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{
		"manifest.txt": false, "courses.json": false, "students.json": false,
		"submissions.json": false, "media/abc.png": false, "voice/1/x.webm": false,
	}
	contents := map[string]string{}
	for _, f := range r.File {
		if _, expected := want[f.Name]; !expected {
			t.Fatalf("лишний файл в архиве: %s", f.Name)
		}
		want[f.Name] = true
		rc, _ := f.Open()
		b, _ := io.ReadAll(rc)
		rc.Close()
		contents[f.Name] = string(b)
	}
	for name, seen := range want {
		if !seen {
			t.Fatalf("в архиве нет %s", name)
		}
	}
	// gone.png молча пропущен — выше проверено отсутствием в списке
	if contents["media/abc.png"] != "PNGDATA" || contents["voice/1/x.webm"] != "VOICEDATA" {
		t.Fatal("содержимое файлов битое")
	}
	if !strings.Contains(contents["courses.json"], "Past Simple") {
		t.Fatal("в courses.json нет урока")
	}
	if !strings.Contains(contents["students.json"], "tok123") {
		t.Fatal("в students.json нет токена")
	}
}
