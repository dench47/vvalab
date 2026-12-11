// Конфиг из окружения. Прод-значения — в .env (в git не попадает).
package config

import "os"

type Config struct {
	Port          string
	DatabaseURL   string
	SessionSecret string
	UploadsDir    string
	// S3-совместимое хранилище загрузок (Beget S3 и т.п.). Пусто — локальная папка.
	S3Enabled           bool
	S3Endpoint          string
	S3Region            string
	S3Bucket            string
	S3AccessKey         string
	S3SecretKey         string
	S3PublicBase        string
	DeepSeekKey         string
	CloudflareAccountID string
	CloudflareAPIToken  string // пусто → генерация упражнений выключена
	TelegramBotToken    string // пусто → уведомления в телеграм выключены
	TelegramStartCode   string // кодовое слово подписки; пусто → /start свободный

	// Почта (письма ученикам: приглашение и данные для входа). Пусто → письма не уходят.
	SMTPHost string
	SMTPPort string
	SMTPUser string
	SMTPPass string
	SMTPFrom string
	// PublicBaseURL — адрес сайта для ссылок в письмах (https://vvalab.com).
	ZoomAccountID       string
	ZoomClientID        string
	ZoomClientSecret    string
	ZoomHostEmail       string
	ZoomSDKClientID     string
	ZoomSDKClientSecret string
	PublicBaseURL       string
	// SMTPVerify — предпроверять существование ящика перед отправкой.
	SMTPVerify bool

	// Ответы учителя за ученика: расходуют ли попытки ученика.
	// false (по умолчанию) — не тратит попытки; true — тратит попытку.
	DemoAnswerSpendsAttempt bool
}

func Load() Config {
	return Config{
		Port:                env("PORT", "8585"),
		DatabaseURL:         env("DATABASE_URL", "postgres://valschool:valschool@localhost:5433/valschool?sslmode=disable"),
		SessionSecret:       env("SESSION_SECRET", "dev-secret"),
		UploadsDir:          env("UPLOADS_DIR", "./uploads"),
		S3Enabled:           env("S3_ENABLED", "0") == "1",
		S3Endpoint:          env("S3_ENDPOINT", ""),
		S3Region:            env("S3_REGION", "ru1"),
		S3Bucket:            env("S3_BUCKET", ""),
		S3AccessKey:         env("S3_ACCESS_KEY", ""),
		S3SecretKey:         env("S3_SECRET_KEY", ""),
		S3PublicBase:        env("S3_PUBLIC_BASE", ""),
		DeepSeekKey:         env("DEEPSEEK_API_KEY", ""),
		CloudflareAccountID: env("CLOUDFLARE_ACCOUNT_ID", ""),
		CloudflareAPIToken:  env("CLOUDFLARE_API_TOKEN", ""),
		TelegramBotToken:    env("TELEGRAM_BOT_TOKEN", ""),
		TelegramStartCode:   env("TELEGRAM_START_CODE", ""),
		SMTPHost:            env("SMTP_HOST", ""),
		SMTPPort:            env("SMTP_PORT", "587"),
		SMTPUser:            env("SMTP_USER", ""),
		SMTPPass:            env("SMTP_PASS", ""),
		SMTPFrom:            env("SMTP_FROM", ""),
		PublicBaseURL:       env("PUBLIC_BASE_URL", "https://vvalab.com"),
		ZoomAccountID:       env("ZOOM_ACCOUNT_ID", ""),
		ZoomClientID:        env("ZOOM_CLIENT_ID", ""),
		ZoomClientSecret:    env("ZOOM_CLIENT_SECRET", ""),
		ZoomHostEmail:       env("ZOOM_HOST_EMAIL", ""),
		ZoomSDKClientID:     env("ZOOM_SDK_CLIENT_ID", ""),
		ZoomSDKClientSecret: env("ZOOM_SDK_CLIENT_SECRET", ""),
		SMTPVerify:          env("SMTP_VERIFY", "1") != "0",
		DemoAnswerSpendsAttempt: env("DEMO_ANSWER_SPENDS_ATTEMPT", "") == "1" ||
			env("DEMO_ANSWER_SPENDS_ATTEMPT", "") == "true",
	}
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
