// Учётная запись учителя (одна).
package store

import (
	"context"
	"database/sql"
	"errors"
)

const teacherCols = `id, email, password_hash, name, brand_name, tagline, about, contacts, photo_url, coalesce(tg_chat_id, 0)`

func scanTeacher(row interface{ Scan(...any) error }) (*Teacher, error) {
	t := &Teacher{}
	if err := row.Scan(&t.ID, &t.Email, &t.PasswordHash, &t.Name, &t.BrandName,
		&t.Tagline, &t.About, &t.Contacts, &t.PhotoURL, &t.TgChatID); err != nil {
		return nil, err
	}
	return t, nil
}

func (db *DB) TeacherByEmail(ctx context.Context, email string) (*Teacher, error) {
	t, err := scanTeacher(db.QueryRowContext(ctx,
		`select `+teacherCols+` from teacher where email = $1`, email))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return t, err
}

func (db *DB) TeacherByID(ctx context.Context, id int64) (*Teacher, error) {
	t, err := scanTeacher(db.QueryRowContext(ctx,
		`select `+teacherCols+` from teacher where id = $1`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return t, err
}

// PublicTeacher — поля учителя для витрины и кабинета ученика.
type PublicTeacher struct {
	BrandName string `json:"brandName"`
	Name      string `json:"name"`
	Tagline   string `json:"tagline"`
	About     string `json:"about"`
	Contacts  string `json:"contacts"`
	PhotoURL  string `json:"photoUrl"`
}

func (db *DB) PublicTeacher(ctx context.Context) (*PublicTeacher, error) {
	p := &PublicTeacher{}
	err := db.QueryRowContext(ctx, `
		select brand_name, name, tagline, about, contacts, photo_url
		from teacher order by id limit 1`).
		Scan(&p.BrandName, &p.Name, &p.Tagline, &p.About, &p.Contacts, &p.PhotoURL)
	if errors.Is(err, sql.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return p, nil
}

// SaveTeacher создаёт учителя либо обновляет пароль/бренд существующего
// (так CLI create-teacher можно звать повторно после смены пароля).
func (db *DB) SaveTeacher(ctx context.Context, email, passwordHash, brandName string) (created bool, err error) {
	var exists bool
	if err = db.QueryRowContext(ctx,
		`select exists(select 1 from teacher where email = $1)`, email).Scan(&exists); err != nil {
		return false, err
	}
	_, err = db.ExecContext(ctx, `
		insert into teacher (email, password_hash, brand_name) values ($1, $2, $3)
		on conflict (email) do update
		  set password_hash = excluded.password_hash, brand_name = excluded.brand_name`,
		email, passwordHash, brandName)
	return !exists, err
}

// UpdateTeacherPassword меняет хеш пароля учителя.
func (db *DB) UpdateTeacherPassword(ctx context.Context, id int64, passwordHash string) error {
	_, err := db.ExecContext(ctx,
		`update teacher set password_hash = $2 where id = $1`, id, passwordHash)
	return err
}

// UpdateTeacherBrand меняет имя/бренд (лендинг).
func (db *DB) UpdateTeacherBrand(ctx context.Context, id int64, brandName string) error {
	_, err := db.ExecContext(ctx,
		`update teacher set brand_name = $2 where id = $1`, id, brandName)
	return err
}

// UpdateTeacherName меняет личное имя (приветствие в кабинете).
func (db *DB) UpdateTeacherName(ctx context.Context, id int64, name string) error {
	_, err := db.ExecContext(ctx,
		`update teacher set name = $2 where id = $1`, id, name)
	return err
}

// UpdateTeacherLanding — тексты и фото витрины (главной страницы).
func (db *DB) UpdateTeacherLanding(ctx context.Context, id int64, tagline, about, contacts, photoURL string) error {
	_, err := db.ExecContext(ctx, `
		update teacher set tagline = $2, about = $3, contacts = $4, photo_url = $5
		where id = $1`, id, tagline, about, contacts, photoURL)
	return err
}

