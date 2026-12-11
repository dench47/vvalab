package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"valschool/internal/blob"
	"valschool/internal/config"
)

func main() {
	dir := flag.String("dir", "/opt/valschool/uploads", "папка загрузок")
	workers := flag.Int("workers", 8, "параллельных загрузок")
	skipExisting := flag.Bool("skip-existing", true, "не перезагружать уже лежащие в S3 файлы")
	dryRun := flag.Bool("dry-run", false, "только показать, что будет загружено")
	prefix := flag.String("prefix", "", "только файлы с таким префиксом (для проверки)")
	flag.Parse()

	cfg := config.Load()
	store := blob.New(blob.Config{
		Enabled: true, Endpoint: cfg.S3Endpoint, Region: cfg.S3Region, Bucket: cfg.S3Bucket,
		AccessKey: cfg.S3AccessKey, SecretKey: cfg.S3SecretKey, PublicBase: cfg.S3PublicBase,
	})
	if store == nil {
		log.Fatal("S3 не настроен: проверь S3_ENDPOINT/BUCKET/ACCESS_KEY/SECRET_KEY")
	}
	root, err := filepath.Abs(*dir)
	if err != nil {
		log.Fatal(err)
	}
	var files []string
	err = filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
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
		rel = filepath.ToSlash(rel)
		if *prefix != "" && !strings.HasPrefix(rel, *prefix) {
			return nil
		}
		files = append(files, rel)
		return nil
	})
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("файлов: %d, папка: %s", len(files), root)
	if *dryRun {
		for i, f := range files {
			if i < 20 {
				fmt.Println(f)
			}
		}
		return
	}
	jobs := make(chan string)
	var wg sync.WaitGroup
	var done, uploaded, skipped, failed int64
	for i := 0; i < *workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for rel := range jobs {
				ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
				if *skipExisting {
					ok, _ := store.Exists(ctx, rel)
					if ok {
						cancel()
						atomic.AddInt64(&skipped, 1)
						continue
					}
				}
				if err := store.PutFile(ctx, rel, filepath.Join(root, filepath.FromSlash(rel))); err != nil {
					log.Printf("ОШИБКА %s: %v", rel, err)
					atomic.AddInt64(&failed, 1)
				} else {
					atomic.AddInt64(&uploaded, 1)
				}
				cancel()
				n := atomic.AddInt64(&done, 1)
				if n%100 == 0 || n == int64(len(files)) {
					log.Printf("прогресс: %d/%d (загружено %d, уже было %d, ошибок %d)",
						n, len(files), atomic.LoadInt64(&uploaded), atomic.LoadInt64(&skipped), atomic.LoadInt64(&failed))
				}
			}
		}()
	}
	for _, rel := range files {
		jobs <- rel
	}
	close(jobs)
	wg.Wait()
	log.Printf("ИТОГО: файлов %d, загружено %d, пропущено %d, ошибок %d",
		len(files), uploaded, skipped, failed)
	if failed > 0 {
		os.Exit(1)
	}
}
