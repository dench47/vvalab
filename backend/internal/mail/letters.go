// Готовые письма: приглашение в класс и данные для входа.
package mail

import (
	"encoding/base64"
	"fmt"
	"html"
	"strings"
)

func base64Encode(b []byte) string { return base64.StdEncoding.EncodeToString(b) }

// baseOf — адрес сайта из ссылки входа (для подсказки «войти вручную»).
func baseOf(link string) string {
	if i := strings.Index(link, "/?"); i > 0 {
		return link[:i]
	}
	if i := strings.Index(link, "/login"); i > 0 {
		return link[:i]
	}
	return link
}

// Letter — данные для входа ученика.
type Letter struct {
	StudentName string
	TeacherName string
	Login       string
	Password    string
	LoginURL    string
}

func (l Letter) subject() string { return "Доступ к занятиям: логин и пароль" }

func (l Letter) html() string {
	return fmt.Sprintf(`<!doctype html><html><body style="margin:0;background:#f5f6f8;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b1f24">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
  <p style="margin:0 0 4px;font-size:13px;color:#6b7280">%s</p>
  <h1 style="margin:0 0 16px;font-size:20px">Здравствуйте, %s!</h1>
  <p style="margin:0 0 16px;font-size:14px;line-height:1.5">Для вас создан доступ к занятиям. Нажмите кнопку — и вы сразу окажетесь в своём кабинете (ссылка подтверждает, что почта ваша).</p>
  <p style="margin:0 0 6px;font-size:15px">Логин:&nbsp;<b>%s</b></p>
  <p style="margin:0 0 16px;font-size:15px">Пароль:&nbsp;<b>%s</b></p>
  <p style="margin:20px 0 8px">
    <a href="%s" style="display:inline-block;background:#2f6fed;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">Войти в аккаунт</a>
  </p>
  <p style="margin:16px 0 0;font-size:13px;color:#6b7280">Если ссылка не откроется — откройте <a href="%s" style="color:#2f6fed">%s</a>, нажмите «Log in» и войдите с логином и паролем выше.</p>
  <p style="margin:12px 0 0;font-size:12px;color:#6b7280">Пароль можно сменить в настройках профиля. Если письмо пришло по ошибке — просто проигнорируйте его.</p>
</div></body></html>`,
		html.EscapeString(l.TeacherName), html.EscapeString(l.StudentName),
		html.EscapeString(l.Login), html.EscapeString(l.Password), html.EscapeString(l.LoginURL),
		html.EscapeString(baseOf(l.LoginURL)), html.EscapeString(baseOf(l.LoginURL)))
}

func (l Letter) text() string {
	return fmt.Sprintf("Здравствуйте, %s!\n\nДоступ к занятиям у %s.\nВойти сразу: %s\n\nЛогин: %s\nПароль: %s\n",
		l.StudentName, l.TeacherName, l.LoginURL, l.Login, l.Password)
}

// SendLetter — письмо с логином и паролем.
func (c *Client) SendLetter(to string, l Letter) error {
	return c.Send(to, l.subject(), l.html(), l.text())
}

// Invite — приглашение по ссылке.
type Invite struct {
	StudentName string
	TeacherName string
	ClassName   string
	InviteURL   string
}

func (i Invite) subject() string { return "Приглашение на занятия" }

func (i Invite) html() string {
	return fmt.Sprintf(`<!doctype html><html><body style="margin:0;background:#f5f6f8;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1b1f24">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:28px">
  <p style="margin:0 0 4px;font-size:13px;color:#6b7280">%s</p>
  <h1 style="margin:0 0 16px;font-size:20px">Приглашение на занятия</h1>
  <p style="margin:0 0 16px;font-size:14px;line-height:1.5">%s приглашает вас в класс «%s». Перейдите по ссылке, укажите имя, почту и пароль — и доступ появится сразу.</p>
  <p style="margin:20px 0 8px">
    <a href="%s" style="display:inline-block;background:#2f6fed;color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:600">Принять приглашение</a>
  </p>
  <p style="margin:12px 0 0;font-size:12px;color:#6b7280">Ссылка персональная: по ней вы попадёте в класс преподавателя.</p>
</div></body></html>`,
		html.EscapeString(i.TeacherName), html.EscapeString(i.TeacherName),
		html.EscapeString(i.ClassName), html.EscapeString(i.InviteURL))
}

func (i Invite) text() string {
	return fmt.Sprintf("Приглашение на занятия.\n%s приглашает вас в класс «%s».\nОткрыть: %s\n",
		i.TeacherName, i.ClassName, i.InviteURL)
}

// SendInvite — письмо-приглашение по ссылке.
func (c *Client) SendInvite(to string, i Invite) error {
	return c.Send(to, i.subject(), i.html(), i.text())
}
