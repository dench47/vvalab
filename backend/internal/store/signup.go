// Одноразовые коды приглашения (4 цифры письмом).
package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// SignupCode — ожидающая регистрация по приглашению.
type SignupCode struct {
	ID       int64
	Email    string
	Name     string
	CodeHash string
	Attempts int
	Expired  bool
}

// StartSignup — сохранить код для почты (старые коды этой почты заменяются).
func (db *DB) StartSignup(ctx context.Context, inviteCode, email, name, codeHash string, ttl time.Duration) error {
	_, err := db.ExecContext(ctx, `
		delete from student_signup where lower(email) = lower($1) and invite_code = $2`,
		email, inviteCode)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, `
		insert into student_signup (invite_code, email, name, code_hash, expires_at)
		values ($1, $2, $3, $4, $5)`,
		inviteCode, email, name, codeHash, time.Now().Add(ttl))
	return err
}

// SignupByEmail — ожидающий код по почте и приглашению.
func (db *DB) SignupByEmail(ctx context.Context, inviteCode, email string) (*SignupCode, error) {
	var s SignupCode
	var expires time.Time
	err := db.QueryRowContext(ctx, `
		select id, email, name, code_hash, attempts, expires_at
		from student_signup
		where lower(email) = lower($1) and invite_code = $2
		order by id desc limit 1`, email, inviteCode).
		Scan(&s.ID, &s.Email, &s.Name, &s.CodeHash, &s.Attempts, &expires)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	s.Expired = time.Now().After(expires)
	return &s, nil
}

// BumpSignupAttempts — +1 к попыткам ввода кода.
func (db *DB) BumpSignupAttempts(ctx context.Context, id int64) error {
	_, err := db.ExecContext(ctx, `update student_signup set attempts = attempts + 1 where id = $1`, id)
	return err
}

// DeleteSignup — код использован/устарел.
func (db *DB) DeleteSignup(ctx context.Context, id int64) error {
	_, err := db.ExecContext(ctx, `delete from student_signup where id = $1`, id)
	return err
}
