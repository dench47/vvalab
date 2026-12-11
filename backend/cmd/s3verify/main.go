package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"

	"valschool/internal/blob"
	"valschool/internal/config"
)

func main() {
	dir := flag.String("dir", "/opt/valschool/uploads", "папка локальных загрузок")
	workers := flag.Int("workers", 24, "параллельных HEAD")
	flag.Parse()
	cfg := config.Load()
	store := blob.New(blob.Config{Enabled: true, Endpoint: cfg.S3Endpoint, Region: cfg.S3Region, Bucket: cfg.S3Bucket, AccessKey: cfg.S3AccessKey, SecretKey: cfg.S3SecretKey, PublicBase: cfg.S3PublicBase})
	if store == nil {
		log.Fatal("S3 не настроен")
	}
	root, _ := filepath.Abs(*dir)
	type fileInfo struct {
		rel  string
		size int64
	}
	var files []fileInfo
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		files = append(files, fileInfo{filepath.ToSlash(rel), info.Size()})
		return nil
	})
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("проверяю %d файлов", len(files))
	jobs := make(chan fileInfo)
	var wg sync.WaitGroup
	var checked, missing, mismatch, ok int64
	var mu sync.Mutex
	for i := 0; i < *workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for f := range jobs {
				ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
				size, err := store.Size(ctx, f.rel)
				cancel()
				if err != nil {
					atomic.AddInt64(&missing, 1)
					mu.Lock()
					log.Printf("НЕТ/ОШИБКА: %s: %v", f.rel, err)
					mu.Unlock()
				} else if size != f.size {
					atomic.AddInt64(&mismatch, 1)
					mu.Lock()
					log.Printf("РАЗМЕР: %s локально %d, в S3 %d", f.rel, f.size, size)
					mu.Unlock()
				} else {
					atomic.AddInt64(&ok, 1)
				}
				n := atomic.AddInt64(&checked, 1)
				if n%1000 == 0 || n == int64(len(files)) {
					log.Printf("проверено %d/%d (ok %d, нет %d, размер %d)", n, len(files), atomic.LoadInt64(&ok), atomic.LoadInt64(&missing), atomic.LoadInt64(&mismatch))
				}
			}
		}()
	}
	for _, f := range files {
		jobs <- f
	}
	close(jobs)
	wg.Wait()
	log.Printf("ИТОГО: файлов %d, ok %d, нет %d, размер %d", len(files), ok, missing, mismatch)
	if missing > 0 || mismatch > 0 {
		os.Exit(1)
	}
	fmt.Println("VERIFY OK")
}
