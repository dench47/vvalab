// Ученики: вход по email и паролю, ссылки-приглашения в класс.
// Ученик не регистрируется сам: его создаёт учитель вручную
// или он приходит по ссылке-приглашению и задаёт пароль сам.
package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

// NewPassword — читаемый пароль для ученика (без похожих символов).
func NewPassword() (string, error) {
	const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
	b := make([]byte, 10)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	for i := range b {
		b[i] = alphabet[int(b[i])%len(alphabet)]
	}
	return string(b), nil
}

// NewFourDigits — 4-значный код приглашения.
func NewFourDigits() (string, error) {
	b := make([]byte, 4)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	out := make([]byte, 4)
	for i := range b {
		out[i] = '0' + b[i]%10
	}
	return string(out), nil
}

// NewInviteCode — 12 случайных байт base64url для /join/{code}.
func NewInviteCode() (string, error) {
	b := make([]byte, 12)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// CreateStudentFull — ученик с почтой и паролем (ручное создание учителем).
func (db *DB) CreateStudentFull(ctx context.Context, name, email, note, passwordHash string) (*Student, error) {
	for range 5 {
		code, err := NewEntryCode()
		if err != nil {
			return nil, err
		}
		token, err := NewToken()
		if err != nil {
			return nil, err
		}
		// имя — часть values, чтобы не плодить запросы
		s, err := scanStudent(db.QueryRowContext(ctx, `
			insert into student (name, token, entry_code, note, email, password_hash)
			values ($1, $2, $3, $4, $5, $6)
			returning `+studentCols, name, token, code, note, email, passwordHash))
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				// занят код/токен/почта: код и токен пробуем ещё, почту — нет
				if strings.Contains(pgErr.ConstraintName, "email") {
					return nil, ErrEmailTaken
				}
				continue
			}
			return nil, err
		}
		return s, nil
	}
	return nil, errors.New("не придумать уникальный код — попробуйте ещё раз")
}

// ErrEmailTaken — почта уже занята другим учеником.
var ErrEmailTaken = errors.New("эта почта уже занята")

// SetStudentPassword — новый пароль ученика (только хеш).
func (db *DB) SetStudentPassword(ctx context.Context, id int64, hash string) error {
	_, err := db.ExecContext(ctx, `update student set password_hash = $2 where id = $1`, id, hash)
	return err
}

// StudentAuthByEmail — ученик и его хеш пароля для входа по почте.
func (db *DB) StudentAuthByEmail(ctx context.Context, email string) (*Student, string, error) {
	row := db.QueryRowContext(ctx, `
		select `+studentCols+`, coalesce(password_hash, '')
		from student where lower(email) = lower($1) and email <> '' limit 1`, strings.TrimSpace(email))
	s := &Student{}
	var hash string
	err := row.Scan(&s.ID, &s.Name, &s.Token, &s.EntryCode, &s.Note, &s.Active, &s.CreatedAt,
		&s.AvatarURL, &s.Email, &s.Phone, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", nil
	}
	if err != nil {
		return nil, "", err
	}
	return s, hash, nil
}

// StudentPasswordHash — текущий хеш пароля ученика.
func (db *DB) StudentPasswordHash(ctx context.Context, id int64) (string, error) {
	var hash string
	err := db.QueryRowContext(ctx, `select coalesce(password_hash, '') from student where id = $1`, id).Scan(&hash)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return hash, err
}

// InviteForClass — ссылка-приглашение класса: существующая или новая.
func (db *DB) InviteForClass(ctx context.Context, classID int64) (string, error) {
	var code string
	err := db.QueryRowContext(ctx,
		`select code from student_invite where class_id = $1 order by id limit 1`, classID).Scan(&code)
	if err == nil {
		return code, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	for range 5 {
		code, err = NewInviteCode()
		if err != nil {
			return "", err
		}
		_, err = db.ExecContext(ctx, `insert into student_invite (class_id, code) values ($1, $2)`, classID, code)
		if err == nil {
			return code, nil
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			continue
		}
		return "", err
	}
	return "", errors.New("не удалось создать ссылку-приглашение")
}

// InviteForTeacher — общая ссылка-приглашение учителя (без класса):
// ученик регистрируется сам и попадает в список «Ученики»; в класс добавим отдельно.
func (db *DB) InviteForTeacher(ctx context.Context) (string, error) {
	var code string
	err := db.QueryRowContext(ctx,
		`select code from student_invite where class_id is null order by id limit 1`).Scan(&code)
	if err == nil {
		return code, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}
	for range 5 {
		code, err = NewInviteCode()
		if err != nil {
			return "", err
		}
		_, err = db.ExecContext(ctx, `insert into student_invite (class_id, code) values (null, $1)`, code)
		if err == nil {
			return code, nil
		}
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			continue
		}
		return "", err
	}
	return "", errors.New("не удалось создать ссылку-приглашение")
}

// InviteExists — есть ли такой код приглашения (без привязки к классу или с ней).
func (db *DB) InviteExists(ctx context.Context, code string) (bool, error) {
	var ok bool
	err := db.QueryRowContext(ctx,
		`select exists(select 1 from student_invite where code = $1)`, strings.TrimSpace(code)).Scan(&ok)
	return ok, err
}

// InviteByCode — класс (может быть 0 для общей ссылки учителя) по коду.
func (db *DB) InviteByCode(ctx context.Context, code string) (classID int64, className string, err error) {
	var cls sql.NullInt64
	var name sql.NullString
	row := db.QueryRowContext(ctx, `
		select i.class_id, c.name
		from student_invite i left join class c on c.id = i.class_id
		where i.code = $1`, strings.TrimSpace(code))
	err = row.Scan(&cls, &name)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", nil
	}
	if err != nil {
		return 0, "", err
	}
	if cls.Valid {
		classID = cls.Int64
	}
	return classID, name.String, nil
}

// TeacherName — имя преподавателя (для писем и страницы приглашения).
func (db *DB) TeacherName(ctx context.Context) (string, error) {
	var name string
	err := db.QueryRowContext(ctx, `select coalesce(name, '') from teacher order by id limit 1`).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}
