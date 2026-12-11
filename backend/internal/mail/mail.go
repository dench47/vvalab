// Письма ученикам: приглашение и данные для входа.
// SMTP настраивается переменными окружения; если он не настроен — письма не
// уходят, но приложение продолжает работать (данные для входа видит учитель).
package mail

import (
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/smtp"
	"strings"
	"time"
)

// ErrNotConfigured — SMTP не настроен: вызывающий решает, что делать.
var ErrNotConfigured = errors.New("почта не настроена")

type Config struct {
	Host string
	Port string
	User string
	Pass string
	From string
	// BaseURL — адрес сайта для ссылок в письме (https://vvalab.com).
	BaseURL string
	// Verify — предпроверять ящик получателя через RCPT TO (по умолчанию да).
	Verify bool
}

func (c Config) Enabled() bool {
	return c.Host != "" && c.Port != ""
}

// plainAuth — AUTH PLAIN без проверки «началось ли TLS внутри smtp-клиента»:
// при порте 465 мы сами обернули соединение в TLS, и встроенный smtp.PlainAuth
// отказывается работать, считая канал нешифрованным.
type plainAuth struct {
	user, pass string
}

func (a plainAuth) Start(server *smtp.ServerInfo) (string, []byte, error) {
	return "PLAIN", []byte("\x00" + a.user + "\x00" + a.pass), nil
}

func (a plainAuth) Next(fromServer []byte, more bool) ([]byte, error) {
	if more {
		return nil, errors.New("smtp: неожиданный запрос сервера при AUTH")
	}
	return nil, nil
}

// loginAuth — AUTH LOGIN (так работает Beget: он не предлагает PLAIN).
// Go сам кодирует возвращённые строки в base64.
type loginAuth struct {
	user, pass string
}

func (a loginAuth) Start(server *smtp.ServerInfo) (string, []byte, error) {
	return "LOGIN", nil, nil
}

func (a loginAuth) Next(fromServer []byte, more bool) ([]byte, error) {
	if !more {
		return nil, nil
	}
	challenge := strings.ToLower(string(fromServer))
	switch {
	case strings.Contains(challenge, "username"), strings.Contains(challenge, "user"):
		return []byte(a.user), nil
	case strings.Contains(challenge, "password"), strings.Contains(challenge, "pass"):
		return []byte(a.pass), nil
	}
	return nil, fmt.Errorf("smtp: неожиданный запрос сервера при AUTH: %q", fromServer)
}

type Client struct {
	cfg Config
}

func New(cfg Config) *Client {
	return &Client{cfg: cfg}
}

func (c *Client) Enabled() bool { return c.cfg.Enabled() }

// Send отправляет письмо (HTML + текстовая версия).
func (c *Client) Send(to, subject, html, text string) error {
	if !c.cfg.Enabled() {
		return ErrNotConfigured
	}
	to = strings.TrimSpace(to)
	if to == "" {
		return errors.New("пустой адрес получателя")
	}
	from := c.cfg.From
	if from == "" {
		from = c.cfg.User
	}
	msg := buildMessage(from, to, subject, html, text)

	addr := net.JoinHostPort(c.cfg.Host, c.cfg.Port)
	var auth smtp.Auth
	if c.cfg.User != "" {
		auth = loginAuth{user: c.cfg.User, pass: c.cfg.Pass}
	}

	// 465 — сразу TLS; иначе — обычное соединение с попыткой STARTTLS.
	conn, err := net.DialTimeout("tcp", addr, 10*time.Second)
	if err != nil {
		return fmt.Errorf("smtp: соединение: %w", err)
	}
	_ = conn.SetDeadline(time.Now().Add(20 * time.Second))

	if c.cfg.Port == "465" {
		tlsConn := tls.Client(conn, &tls.Config{ServerName: c.cfg.Host, MinVersion: tls.VersionTLS12})
		if err := tlsConn.Handshake(); err != nil {
			conn.Close()
			return fmt.Errorf("smtp: tls: %w", err)
		}
		conn = tlsConn
	}

	client, err := smtp.NewClient(conn, c.cfg.Host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("smtp: клиент: %w", err)
	}
	defer client.Close()

	if c.cfg.Port != "465" {
		if ok, _ := client.Extension("STARTTLS"); ok {
			if err := client.StartTLS(&tls.Config{ServerName: c.cfg.Host, MinVersion: tls.VersionTLS12}); err != nil {
				return fmt.Errorf("smtp: starttls: %w", err)
			}
		}
	}
	if auth != nil {
		if ok, params := client.Extension("AUTH"); ok {
			// LOGIN — основной (Beget), PLAIN — фолбэк для других провайдеров
			chosen := auth
			if !strings.Contains(strings.ToUpper(params), "LOGIN") {
				chosen = plainAuth{user: c.cfg.User, pass: c.cfg.Pass}
			}
			if err := client.Auth(chosen); err != nil {
				return fmt.Errorf("smtp: авторизация: %w", err)
			}
		}
	}
	if err := client.Mail(addressOf(from)); err != nil {
		return fmt.Errorf("smtp: отправитель: %w", err)
	}
	if err := client.Rcpt(addressOf(to)); err != nil {
		return fmt.Errorf("smtp: получатель: %w", err)
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp: данные: %w", err)
	}
	if _, err := w.Write([]byte(msg)); err != nil {
		return fmt.Errorf("smtp: запись: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("smtp: закрытие: %w", err)
	}
	return client.Quit()
}

// addressOf — чистый адрес из «Имя <a@b>» (конверт MAIL FROM принимает только адрес).
func addressOf(s string) string {
	if i := strings.LastIndex(s, "<"); i >= 0 {
		if j := strings.Index(s[i:], ">"); j > 0 {
			return strings.TrimSpace(s[i+1 : i+j])
		}
	}
	return strings.TrimSpace(s)
}

func buildMessage(from, to, subject, html, text string) string {
	boundary := "vvlab-" + randomHex(12)
	msgID := "<" + randomHex(16) + "@vvalab.com>"
	replyTo := addressOf(from)
	if replyTo == "" {
		replyTo = from
	}
	var b strings.Builder
	b.WriteString("From: " + from + "\r\n")
	b.WriteString("To: " + to + "\r\n")
	b.WriteString("Reply-To: " + replyTo + "\r\n")
	b.WriteString("Subject: " + encodeHeader(subject) + "\r\n")
	b.WriteString("Message-ID: " + msgID + "\r\n")
	b.WriteString("MIME-Version: 1.0\r\n")
	b.WriteString("Date: " + time.Now().Format(time.RFC1123Z) + "\r\n")
	b.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n")
	b.WriteString("\r\n")
	// текстовая версия
	b.WriteString("--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/plain; charset=\"UTF-8\"\r\n")
	b.WriteString("Content-Transfer-Encoding: 8bit\r\n\r\n")
	if strings.TrimSpace(text) == "" {
		b.WriteString(stripTags(html))
	} else {
		b.WriteString(text)
	}
	b.WriteString("\r\n")
	// html
	b.WriteString("--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/html; charset=\"UTF-8\"\r\n")
	b.WriteString("Content-Transfer-Encoding: 8bit\r\n\r\n")
	b.WriteString(html)
	b.WriteString("\r\n")
	b.WriteString("--" + boundary + "--\r\n")
	return b.String()
}

// randomHex — случайные байты в hex (для границы MIME и Message-ID).
func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%d", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

// stripTags — грубая текстовая версия HTML на случай, если текста не передали.
func stripTags(s string) string {
	var out strings.Builder
	inTag := false
	for _, r := range s {
		switch {
		case r == '<':
			inTag = true
		case r == '>':
			inTag = false
		case !inTag:
			out.WriteRune(r)
		}
	}
	return out.String()
}

// encodeHeader — UTF-8 заголовок в RFC 2047 (кириллица в теме письма).
func encodeHeader(s string) string {
	needEnc := false
	for _, r := range s {
		if r > 127 {
			needEnc = true
			break
		}
	}
	if !needEnc {
		return s
	}
	return "=?UTF-8?B?" + base64Encode([]byte(s)) + "?="
}
