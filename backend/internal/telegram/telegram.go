// Телеграм-бот уведомлений преподавателя: long polling (без вебхуков и
// внешних брокеров). /start привязывает чат — дальше сюда летят события
// школы (заявки, домашка на проверку, сообщения учеников).
package telegram

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const apiBase = "https://api.telegram.org"

type Client struct {
	token     string
	startCode string // кодовое слово для /start; пусто — подписка открыта
	http      *http.Client
	// onStart подписывает чат на уведомления (/start), onStop отписывает (/stop).
	onStart func(chatID int64, name string) error
	onStop  func(chatID int64) error
	// чаты, которым бот сказал «введите код» и ждём его (только внутри Run).
	pending map[int64]bool
}

func New(token, startCode string, onStart func(chatID int64, name string) error, onStop func(chatID int64) error) *Client {
	return &Client{
		token:     token,
		startCode: startCode,
		http:      &http.Client{Timeout: 40 * time.Second},
		onStart:   onStart,
		onStop:    onStop,
		pending:   map[int64]bool{},
	}
}

func (c *Client) Enabled() bool { return c != nil && c.token != "" }

// Run — цикл getUpdates до отмены контекста. Невалидный токен (401)
// останавливает цикл: ретраи каждые 3 секунды бессмысленны.
func (c *Client) Run(ctx context.Context) {
	log.Printf("телеграм: опрашиваю обновления (@%s)", c.me(ctx))
	offset := int64(0)
	for ctx.Err() == nil {
		updates, err := c.getUpdates(ctx, offset)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			if strings.Contains(err.Error(), "401") {
				log.Printf("телеграм: токен отклонён (401), бот остановлен: %v", err)
				return
			}
			log.Printf("телеграм: %v", err)
			select {
			case <-time.After(3 * time.Second):
			case <-ctx.Done():
				return
			}
			continue
		}
		for _, u := range updates {
			offset = u.UpdateID + 1
			c.handle(ctx, u)
		}
	}
}

// me — имя бота для стартового лога (не критично, при ошибке — пусто).
func (c *Client) me(ctx context.Context) string {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, apiBase+"/bot"+c.token+"/getMe", nil)
	if err != nil {
		return ""
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var out struct {
		OK     bool `json:"ok"`
		Result struct {
			Username string `json:"username"`
		} `json:"result"`
	}
	if json.NewDecoder(resp.Body).Decode(&out) != nil || !out.OK {
		return ""
	}
	return out.Result.Username
}

func (c *Client) handle(ctx context.Context, u update) {
	if u.Message == nil || u.Message.Chat == nil || u.Message.Text == "" {
		return
	}
	text := strings.TrimSpace(u.Message.Text)
	chatID := u.Message.Chat.ID
	switch {
	case strings.HasPrefix(text, "/start"):
		// код может прийти сразу: /start КОД (работает и по ссылке t.me/bot?start=КОД)
		code := strings.TrimSpace(strings.TrimPrefix(text, "/start"))
		if c.startCode == "" || code == c.startCode {
			log.Printf("телеграм: /start от %s (чат %d) — подписка", u.Message.From.label(), chatID)
			c.subscribe(ctx, chatID, u.Message.From.label())
			return
		}
		log.Printf("телеграм: /start от %s (чат %d) — без кода, жду кодовое слово", u.Message.From.label(), chatID)
		c.pending[chatID] = true
		c.Send(ctx, chatID, "Это бот школы — только для своих. Отправьте кодовое слово одним сообщением.")
	case strings.HasPrefix(text, "/stop"):
		log.Printf("телеграм: /stop от %s (чат %d)", u.Message.From.label(), chatID)
		delete(c.pending, chatID)
		if c.onStop != nil {
			if err := c.onStop(chatID); err == nil {
				c.Send(ctx, chatID, "Готово, уведомления сюда больше не приходят. Вернуть их — /start")
			}
		}
	case strings.HasPrefix(text, "/chatid"):
		c.Send(ctx, chatID, "chat_id: "+strconv.FormatInt(chatID, 10))
	default:
		// ждём кодовое слово от этого чата
		if c.startCode != "" && c.pending[chatID] {
			if text == c.startCode {
				log.Printf("телеграм: кодовое слово от %s (чат %d) — подписка", u.Message.From.label(), chatID)
				delete(c.pending, chatID)
				c.subscribe(ctx, chatID, u.Message.From.label())
			} else {
				log.Printf("телеграм: неверный код от %s (чат %d)", u.Message.From.label(), chatID)
				c.Send(ctx, chatID, "Код не подошёл. Попробуйте ещё раз или напишите преподавателю.")
			}
		}
	}
}

// subscribe — оформить подписку и поприветствовать.
func (c *Client) subscribe(ctx context.Context, chatID int64, name string) {
	if c.onStart == nil {
		return
	}
	if err := c.onStart(chatID, name); err == nil {
		c.Send(ctx, chatID,
			"Готово! Это бот вашей школы. Теперь сюда будут приходить уведомления: новые заявки с сайта, домашние задания на проверку и сообщения учеников.\n\nОтписаться — /stop")
	}
}

// Send — текст в чат (без разметки, чтобы ничего не ломалось).
func (c *Client) Send(ctx context.Context, chatID int64, text string) error {
	if !c.Enabled() || chatID == 0 {
		return nil
	}
	payload := map[string]any{"chat_id": chatID, "text": text}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		apiBase+"/bot"+c.token+"/sendMessage", strings.NewReader(string(body)))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("telegram %d", res.StatusCode)
	}
	return nil
}

type tgUser struct {
	FirstName string `json:"first_name"`
	Username  string `json:"username"`
}

// label — как показать подписчика в таблице (имя или @юзернейм).
func (u *tgUser) label() string {
	if u == nil {
		return ""
	}
	if u.Username != "" {
		return "@" + u.Username
	}
	return u.FirstName
}

type update struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		Chat *struct {
			ID int64 `json:"id"`
		} `json:"chat"`
		From *tgUser `json:"from"`
		Text string  `json:"text"`
	} `json:"message"`
}

func (c *Client) getUpdates(ctx context.Context, offset int64) ([]update, error) {
	url := fmt.Sprintf("%s/bot%s/getUpdates?timeout=30&offset=%d", apiBase, c.token, offset)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("telegram %d: %.100s", res.StatusCode, string(data))
	}
	var out struct {
		Result []update `json:"result"`
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out.Result, nil
}
