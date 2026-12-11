// Предпроверка адреса получателя: спрашиваем почтовый сервер домена,
// существует ли ящик, ДО отправки. Для нашего домена Beget отвечает точно
// (250 «принято» / 550 «user not found»), поэтому отбивки в основной ящик
// больше не летят, а учитель сразу видит «такого адреса нет».
package mail

import (
	"errors"
	"net"
	"net/smtp"
	"net/textproto"
	"strings"
	"sync"
	"time"
)

type VerifyStatus int

const (
	VerifyUnknown VerifyStatus = iota // сервер не дал ответа (greylisting, 4xx, нет MX)
	VerifyExists                     // ящик есть
	VerifyMissing                    // сервер прямо сказал: такого ящика нет
)

type cacheEntry struct {
	status VerifyStatus
	at     time.Time
}

var (
	verifyMu    sync.Mutex
	verifyCache = map[string]cacheEntry{}
)

const verifyTTL = 10 * time.Minute

// VerifyRecipient — проверка ящика через RCPT TO на MX домена.
// Ошибки сети/таймауты дают VerifyUnknown: письмо всё равно пробуем отправить.
func (c *Client) VerifyRecipient(address string) VerifyStatus {
	address = strings.TrimSpace(address)
	at := strings.LastIndex(address, "@")
	if at <= 0 || at == len(address)-1 {
		return VerifyMissing
	}
	domain := strings.ToLower(address[at+1:])
	if !c.cfg.Verify {
		return VerifyUnknown
	}

	key := strings.ToLower(address)
	verifyMu.Lock()
	if e, ok := verifyCache[key]; ok && time.Since(e.at) < verifyTTL {
		verifyMu.Unlock()
		return e.status
	}
	verifyMu.Unlock()

	status := probeRecipient(address, domain, c.cfg.From, c.cfg.Host)
	verifyMu.Lock()
	verifyCache[key] = cacheEntry{status: status, at: time.Now()}
	verifyMu.Unlock()
	return status
}

func probeRecipient(address, domain, from, smtpHost string) VerifyStatus {
	mxs, err := net.LookupMX(domain)
	if err != nil || len(mxs) == 0 {
		if _, aerr := net.LookupHost(domain); aerr != nil {
			return VerifyMissing // домена не существует — адрес точно мёртвый
		}
		return VerifyUnknown
	}
	envelope := addressOf(from)
	if envelope == "" {
		envelope = "postmaster@" + smtpHost
	}
	for _, mx := range mxs {
		host := strings.TrimSuffix(mx.Host, ".")
		if status := probeMX(host, address, envelope); status != VerifyUnknown {
			return status
		}
	}
	return VerifyUnknown
}

func probeMX(host, address, envelope string) VerifyStatus {
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, "25"), 5*time.Second)
	if err != nil {
		return VerifyUnknown
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(12 * time.Second))

	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return VerifyUnknown
	}
	defer client.Close()
	if err := client.Hello("vvalab.com"); err != nil {
		return VerifyUnknown
	}
	if err := client.Mail(envelope); err != nil {
		return VerifyUnknown
	}
	err = client.Rcpt(address)
	if err == nil {
		_ = client.Reset()
		return VerifyExists
	}
	var tp *textproto.Error
	if errors.As(err, &tp) {
		switch tp.Code {
		case 550, 551, 553:
			return VerifyMissing
		}
	}
	return VerifyUnknown
}
