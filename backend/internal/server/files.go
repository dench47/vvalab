// Файловые мелочи: сохранение загруженного файла под уникальным именем.
package server

import (
	"context"
	"io"
	"os"
	"path/filepath"
)

func saveFile(uploadsDir, sub, name string, data []byte) error {
	dir := filepath.Join(uploadsDir, sub)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, name), data, 0o644)
}

// saveUpload — единая точка записи загруженных файлов: S3, если включён,
// иначе локальная папка uploads (для тестов/отката).
func (s *Server) saveUpload(ctx context.Context, sub, name string, data []byte) error {
	key := filepath.ToSlash(filepath.Join(sub, name))
	if s.blob != nil {
		return s.blob.Put(ctx, key, data)
	}
	return saveFile(s.cfg.UploadsDir, sub, name, data)
}

// readUpload — прочитать файл загрузки (из S3 или локально).
func (s *Server) readUpload(ctx context.Context, key string) ([]byte, error) {
	key = filepath.ToSlash(filepath.Clean("/" + key))
	key = key[1:]
	if s.blob != nil {
		return s.blob.Get(ctx, key)
	}
	return os.ReadFile(filepath.Join(s.cfg.UploadsDir, key))
}

// openUpload — открыть файл загрузки потоком (для экспортного ZIP).
func (s *Server) openUpload(ctx context.Context, key string) (io.ReadCloser, error) {
	key = filepath.ToSlash(filepath.Clean("/" + key))
	key = key[1:]
	if s.blob != nil {
		return s.blob.Open(ctx, key)
	}
	return os.Open(filepath.Join(s.cfg.UploadsDir, key))
}
