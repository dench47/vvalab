// Точка входа: конфиг из окружения → пул БД → роутер → :8585.
package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"valschool/internal/config"
	"valschool/internal/server"
	"valschool/internal/store"
)

func main() {
	cfg := config.Load()

	db, err := store.Open(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("база: %v", err)
	}
	defer db.Close()
	if err := db.PingWithTimeout(5 * time.Second); err != nil {
		log.Fatalf("база недоступна (%s): %v", cfg.DatabaseURL, err)
	}

	// телеграм-бот уведомлений: живёт вместе с сервером
	botCtx, botCancel := context.WithCancel(context.Background())
	defer botCancel()
	s, handler := server.NewFull(cfg, db)
	if cfg.TelegramBotToken != "" {
		log.Println("телеграм-бот уведомлений запущен (ожидает /start)")
		go s.RunTelegram(botCtx)
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		log.Printf("valschool api на :%s (healthz: /api/healthz)", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("сервер: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	log.Println("остановлен")
}
