// Письмо с кодом приглашения (4 цифры).
package mail

import (
	"fmt"
	"html"
	"strings"
)

// Code — код для входа по приглашению.
type Code struct {
	TeacherName string
	ClassName   string
	Email       string
	Code        string
	JoinURL     string
}

// classSuffix — « в класс «X»» или пустая строка для общей ссылки учителя.
func classSuffix(name string) string {
	if strings.TrimSpace(name) == "" {
		return ""
	}
	return " в класс «" + html.EscapeString(name) + "»"
}

func (c Code) subject() string { return "Код для входа на платформу" }

func (c Code) htmlLetter() string {
	return fmt.Sprintf(`<!doctype html><html><body style="margin:0;background:#f5f6f8;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b1f24">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
  <p style="margin:0 0 4px;font-size:13px;color:#6b7280">%s</p>
  <h1 style="margin:0 0 16px;font-size:20px">Код для входа</h1>
  <p style="margin:0 0 16px;font-size:14px;line-height:1.5">Вы регистрируетесь по приглашению в класс «%s». Введите этот код на странице приглашения:</p>
  <p style="margin:0 0 20px;font-size:34px;font-weight:700;letter-spacing:8px;text-align:center;background:#f1f5ff;border-radius:12px;padding:14px 0">%s</p>
  <p style="margin:0 0 8px">
    <a href="%s" style="display:inline-block;background:#2f6fed;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">Войти в аккаунт</a>
  </p>
  <p style="margin:12px 0 0;font-size:12px;color:#6b7280">Код действует 15 минут. Один и тот же код будет вашим паролем при входе — позже его можно сменить в настройках профиля.</p>
</div></body></html>`,
		html.EscapeString(c.TeacherName), classSuffix(c.ClassName),
		html.EscapeString(c.Code), html.EscapeString(c.JoinURL))
}

func (c Code) textLetter() string {
	return fmt.Sprintf("Код для входа: %s\nКласс: %s\nВвести код: %s\nКод действует 15 минут.\n",
		c.Code, c.ClassName, c.JoinURL)
}

// SendCode — письмо с 4-значным кодом приглашения.
func (c *Client) SendCode(to string, letter Code) error {
	return c.Send(to, letter.subject(), letter.htmlLetter(), letter.textLetter())
}
