// CLI: создать/обновить учётку учителя.
//
//	go run ./cmd/create-teacher -email valeria@example.com -password 'сложный пароль' -brand 'Валерия · English'
//
// Повторный запуск с тем же email обновляет пароль и бренд.
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"time"

	"valschool/internal/auth"
	"valschool/internal/config"
	"valschool/internal/store"
)

func main() {
	email := flag.String("email", "", "email учителя (логин)")
	password := flag.String("password", "", "пароль")
	brand := flag.String("brand", "", "имя/бренд для лендинга")
	flag.Parse()

	if *email == "" || *password == "" {
		log.Fatal("нужны флаги -email и -password")
	}

	cfg := config.Load()
	db, err := store.Open(cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("база: %v", err)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := db.PingWithTimeout(5 * time.Second); err != nil {
		log.Fatalf("база недоступна: %v", err)
	}

	hash, err := auth.HashPassword(*password)
	if err != nil {
		log.Fatalf("хеш: %v", err)
	}
	created, err := db.SaveTeacher(ctx, *email, hash, *brand)
	if err != nil {
		log.Fatalf("сохранение: %v", err)
	}
	if created {
		fmt.Println("учитель создан:", *email)
	} else {
		fmt.Println("учитель обновлён:", *email)
	}
}
