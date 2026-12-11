// Роутер API. Все доменные маршруты навешиваются файлами этого пакета
// (auth.go, courses.go, blocks.go, students.go, studentzone.go, reviews.go,
// media.go, export.go) через route-методы структуры Server.
package server

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"valschool/internal/ai"
	"valschool/internal/blob"
	"valschool/internal/config"
	"valschool/internal/mail"
	"valschool/internal/notify"
	"valschool/internal/store"
	"valschool/internal/telegram"
)

type Server struct {
	cfg      config.Config
	db       *store.DB
	ai       *ai.Client
	hub      *notify.Hub      // мгновенные события (SSE)
	classHub *classHub        // WebSocket комнат классов
	tg       *telegram.Client // уведомления преподавателю в телеграм
	mailer   *mail.Client     // письма ученикам (если SMTP настроен)
	blob     *blob.Store      // S3-хранилище загрузок; nil — локальная папка
}

// NewFull — как New, но наружу отдаёт и сам Server: он нужен main'у для
// запуска телеграм-бота (New возвращает только http.Handler-роутер).
func NewFull(cfg config.Config, db *store.DB) (*Server, http.Handler) {
	s := &Server{
		cfg: cfg, db: db,
		ai:       ai.New(cfg.DeepSeekKey),
		hub:      notify.NewHub(),
		classHub: newClassHub(),
		mailer: mail.New(mail.Config{
			Host: cfg.SMTPHost, Port: cfg.SMTPPort, User: cfg.SMTPUser,
			Pass: cfg.SMTPPass, From: cfg.SMTPFrom, BaseURL: cfg.PublicBaseURL, Verify: cfg.SMTPVerify,
		}),
		blob: blob.New(blob.Config{
			Enabled: cfg.S3Enabled, Endpoint: cfg.S3Endpoint, Region: cfg.S3Region,
			Bucket: cfg.S3Bucket, AccessKey: cfg.S3AccessKey, SecretKey: cfg.S3SecretKey,
			PublicBase: cfg.S3PublicBase,
		}),
	}
	if cfg.TelegramBotToken != "" {
		s.tg = telegram.New(cfg.TelegramBotToken, cfg.TelegramStartCode,
			func(chatID int64, name string) error {
				return db.AddTgSubscriber(context.Background(), chatID, name)
			},
			func(chatID int64) error {
				return db.RemoveTgSubscriber(context.Background(), chatID)
			})
	}

	r := chi.NewRouter()
	r.Use(middleware.RequestID, middleware.RealIP, middleware.Logger, middleware.Recoverer)

	r.Route("/api", func(r chi.Router) {
		r.Get("/healthz", s.healthz)
		s.routes(r)
	})
	s.mountMedia(r) // статика /media/* — публично, вне /api
	s.mountSPA(r)   // встроенный фронт (прод); в деве фронт на Vite

	return s, r
}

func New(cfg config.Config, db *store.DB) http.Handler {
	_, h := NewFull(cfg, db)
	return h
}

// RunTelegram — цикл бота до отмены контекста (вызывается из main).
func (s *Server) RunTelegram(ctx context.Context) {
	if s.tg != nil {
		s.tg.Run(ctx)
	}
}

// notifyTelegram — событие школы всем подписчикам бота (фоном): и разработчику,
// и преподавателю — каждый, кто нажал /start.
func (s *Server) notifyTelegram(text string) {
	if s.tg == nil || !s.tg.Enabled() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		chats, err := s.db.TgSubscribers(ctx)
		if err != nil {
			log.Printf("телеграм: не получил подписчиков: %v", err)
			return
		}
		for _, chatID := range chats {
			if err := s.tg.Send(ctx, chatID, text); err != nil {
				log.Printf("телеграм: не доставлено чату %d: %v", chatID, err)
			}
		}
	}()
}

// routes: публичное — бренд; доменное — за куки-сессией учителя.
func (s *Server) routes(r chi.Router) {
	s.routeAuth(r)
	s.routePublic(r)
	s.routeOnboardingPublic(r)
	s.routeStudentZone(r) // доступ по токену вместо сессии
	r.Group(func(r chi.Router) {
		r.Use(s.authMiddleware)
		s.routeCourses(r)
		s.routePreview(r)
		s.routeCourseFolders(r)
		s.routeBlocks(r)
		s.routeMedia(r)
		s.routeStudents(r)
		s.routeOnboardingTeacher(r)
		s.routeClassroom(r)
		s.routeReviews(r)
		s.routeSchedule(r)
		s.routeAI(r)
		s.routeDictionary(r)
		s.routeStudentDictionary(r)
		s.routeApplications(r)
		s.routeEvents(r)
	})
}

// authMiddleware — адаптер requireAuth под chi.Use.
func (s *Server) authMiddleware(next http.Handler) http.Handler {
	return s.requireAuth(next.ServeHTTP)
}

func (s *Server) healthz(w http.ResponseWriter, req *http.Request) {
	ctx, cancel := context.WithTimeout(req.Context(), dbTimeout)
	defer cancel()
	status := "ok"
	if err := s.db.PingContext(ctx); err != nil {
		status = "db-down"
	}
	code := http.StatusOK
	if status != "ok" {
		code = http.StatusServiceUnavailable
	}
	writeJSON(w, code, map[string]string{"status": status})
}

const dbTimeout = 5 * time.Second // секунды на запросы к БД по умолчанию

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
