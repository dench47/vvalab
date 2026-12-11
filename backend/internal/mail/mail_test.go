package mail

import (
	"bufio"
	"net"
	"strings"
	"testing"
	"time"
)

// fakeSMTP — минимальный SMTP-сервер: принимает письмо и складывает его в канал.
func fakeSMTP(t *testing.T) (addr string, got chan string) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	got = make(chan string, 1)
	go func() {
		defer ln.Close()
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				r := bufio.NewReader(c)
				w := bufio.NewWriter(c)
				write := func(s string) { w.WriteString(s + "\r\n"); w.Flush() }
				write("220 fake ESMTP")
				var data strings.Builder
				inData := false
				for {
					line, err := r.ReadString('\n')
					if err != nil {
						return
					}
					line = strings.TrimRight(line, "\r\n")
					if inData {
						if line == "." {
							inData = false
							got <- data.String()
							data.Reset()
							write("250 ok")
							continue
						}
						data.WriteString(line + "\n")
						continue
					}
					switch {
					case strings.HasPrefix(line, "EHLO"), strings.HasPrefix(line, "HELO"):
						write("250-fake")
						write("250 SIZE 10485760")
					case strings.HasPrefix(line, "MAIL FROM"):
						write("250 ok")
					case strings.HasPrefix(line, "RCPT TO"):
						write("250 ok")
					case strings.HasPrefix(line, "DATA"):
						inData = true
						write("354 go ahead")
					case strings.HasPrefix(strings.ToUpper(line), "AUTH LOGIN"):
						write("334 VXNlcm5hbWU6")   // Username:
						line2, _ := r.ReadString('\n')
						_ = line2
						write("334 UGFzc3dvcmQ6")   // Password:
						line3, _ := r.ReadString('\n')
						_ = line3
						write("235 ok")
					case strings.HasPrefix(line, "QUIT"):
						write("221 bye")
						return
					default:
						write("250 ok")
					}
				}
			}(conn)
		}
	}()
	return ln.Addr().String(), got
}

func TestSendLetter(t *testing.T) {
	addr, got := fakeSMTP(t)
	host, port, _ := net.SplitHostPort(addr)
	c := New(Config{Host: host, Port: port, From: "no-reply@vvalab.com", BaseURL: "https://vvalab.com"})
	if err := c.SendLetter("pupil@example.com", Letter{
		StudentName: "Денис", TeacherName: "Валерия",
		Login: "pupil@example.com", Password: "k7Tm2pQ9", LoginURL: "https://vvalab.com/?el=e1.40.1795800000.sig",
	}); err != nil {
		t.Fatalf("отправка: %v", err)
	}
	select {
	case msg := <-got:
		for _, want := range []string{"To: pupil@example.com", "pupil@example.com", "k7Tm2pQ9", "vvalab.com/?el=",
			"multipart/alternative", "Content-Type: text/plain", "Message-ID:", "Reply-To:"} {
			if !strings.Contains(msg, want) {
				t.Fatalf("в письме нет %q:\n%s", want, msg)
			}
		}
	case <-time.After(3 * time.Second):
		t.Fatal("письмо не пришло на тестовый SMTP")
	}
}

func TestSendInvite(t *testing.T) {
	addr, got := fakeSMTP(t)
	host, port, _ := net.SplitHostPort(addr)
	c := New(Config{Host: host, Port: port, From: "no-reply@vvalab.com"})
	if err := c.SendInvite("pupil@example.com", Invite{
		TeacherName: "Валерия", ClassName: "Prepositions", InviteURL: "https://vvalab.com/join/abc123",
	}); err != nil {
		t.Fatalf("отправка: %v", err)
	}
	select {
	case msg := <-got:
		if !strings.Contains(msg, "/join/abc123") {
			t.Fatalf("в письме нет ссылки:\n%s", msg)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("письмо не пришло")
	}
}

func TestNotConfigured(t *testing.T) {
	c := New(Config{})
	if c.Enabled() {
		t.Fatal("без хоста/порта почта должна быть выключена")
	}
	if err := c.SendLetter("a@b.c", Letter{}); err != ErrNotConfigured {
		t.Fatalf("ждали ErrNotConfigured, получили %v", err)
	}
}
