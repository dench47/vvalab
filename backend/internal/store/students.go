// Ученики: токен-ссылки, доступ к курсам, точечные уроки.
package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"

	"github.com/jackc/pgx/v5/pgconn"
)

// NewToken — 18 случайных байт в base64url (24 символа) для /s/{token}.
func NewToken() (string, error) {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// NewEntryCode — 6 читаемых символов (без I/L/O/0/1) для входа по коду.
func NewEntryCode() (string, error) {
	const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
	b := make([]byte, 6)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	for i := range b {
		b[i] = alphabet[int(b[i])%len(alphabet)]
	}
	return string(b), nil
}

const studentCols = `id, name, token, coalesce(entry_code, ''), note, active, created_at, avatar_url, email, phone`

func scanStudent(row interface{ Scan(...any) error }) (*Student, error) {
	s := &Student{}
	if err := row.Scan(&s.ID, &s.Name, &s.Token, &s.EntryCode, &s.Note, &s.Active, &s.CreatedAt, &s.AvatarURL, &s.Email, &s.Phone); err != nil {
		return nil, err
	}
	return s, nil
}

func (db *DB) ListStudents(ctx context.Context) ([]Student, error) {
	rows, err := db.QueryContext(ctx,
		`select `+studentCols+` from student order by lower(name), id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Student
	for rows.Next() {
		s, err := scanStudent(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *s)
	}
	return out, rows.Err()
}

func (db *DB) CreateStudent(ctx context.Context, name, note string) (*Student, error) {
	// код короткий, коллизии возможны — пробуем несколько раз
	for range 5 {
		code, err := NewEntryCode()
		if err != nil {
			return nil, err
		}
		token, err := NewToken()
		if err != nil {
			return nil, err
		}
		s, err := scanStudent(db.QueryRowContext(ctx, `
			insert into student (name, token, entry_code, note) values ($1, $2, $3, $4)
			returning `+studentCols, name, token, code, note))
		if err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23505" {
				continue // коллизия кода/токена — пробуем другой
			}
			return nil, err
		}
		return s, nil
	}
	return nil, errors.New("не придумать уникальный код — попробуйте ещё раз")
}

func (db *DB) UpdateStudent(ctx context.Context, id int64, name, note string, active bool) (*Student, error) {
	s, err := scanStudent(db.QueryRowContext(ctx, `
		update student set name = $2, note = $3, active = $4 where id = $1
		returning `+studentCols, id, name, note, active))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

func (db *DB) DeleteStudent(ctx context.Context, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from student where id = $1`, id)
	if err != nil {
		return false, err
	}
	affected, err := tag.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (db *DB) RegenerateToken(ctx context.Context, id int64) (*Student, error) {
	token, err := NewToken()
	if err != nil {
		return nil, err
	}
	s, err := scanStudent(db.QueryRowContext(ctx, `
		update student set token = $2 where id = $1
		returning `+studentCols, id, token))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

// StudentByToken — вход ученика по личной ссылке.
func (db *DB) StudentByToken(ctx context.Context, token string) (*Student, error) {
	s, err := scanStudent(db.QueryRowContext(ctx,
		`select `+studentCols+` from student where token = $1`, token))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

// StudentByID — ученик по id (для карточки и сброса пароля).
func (db *DB) StudentByID(ctx context.Context, id int64) (*Student, error) {
	s, err := scanStudent(db.QueryRowContext(ctx,
		`select `+studentCols+` from student where id = $1`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

// StudentByEntryCode — вход ученика по короткому коду (только активные).
func (db *DB) StudentByEntryCode(ctx context.Context, code string) (*Student, error) {
	s, err := scanStudent(db.QueryRowContext(ctx,
		`select `+studentCols+` from student where entry_code = $1 and active`, code))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

func (db *DB) GrantCourse(ctx context.Context, studentID, courseID int64) error {
	_, err := db.ExecContext(ctx, `
		insert into course_access (student_id, course_id) values ($1, $2)
		on conflict do nothing`, studentID, courseID)
	return err
}

func (db *DB) RevokeCourse(ctx context.Context, studentID, courseID int64) error {
	_, err := db.ExecContext(ctx,
		`delete from course_access where student_id = $1 and course_id = $2`, studentID, courseID)
	return err
}

func (db *DB) StudentCourseIDs(ctx context.Context, studentID int64) ([]int64, error) {
	rows, err := db.QueryContext(ctx,
		`select course_id from course_access where student_id = $1 order by course_id`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

func (db *DB) AssignLesson(ctx context.Context, studentID, lessonID int64) error {
	_, err := db.ExecContext(ctx, `
		insert into assignment (student_id, lesson_id) values ($1, $2)
		on conflict do nothing`, studentID, lessonID)
	return err
}

func (db *DB) UnassignLesson(ctx context.Context, studentID, lessonID int64) error {
	_, err := db.ExecContext(ctx,
		`delete from assignment where student_id = $1 and lesson_id = $2`, studentID, lessonID)
	return err
}

// StudentAssignmentIDs — id точечно назначенных уроков.
func (db *DB) StudentAssignmentIDs(ctx context.Context, studentID int64) ([]int64, error) {
	rows, err := db.QueryContext(ctx,
		`select lesson_id from assignment where student_id = $1 order by lesson_id`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// FlatLesson — строка для списка «опубликованные уроки» (выбор точечного назначения).
type FlatLesson struct {
	LessonID    int64  `json:"id"`
	LessonTitle string `json:"title"`
	ModuleTitle string `json:"module"`
	CourseTitle string `json:"course"`
	CourseID    int64  `json:"courseId"`
}

func (db *DB) ListPublishedLessons(ctx context.Context) ([]FlatLesson, error) {
	rows, err := db.QueryContext(ctx, `
		select l.id, l.title, m.title, c.title, c.id
		from lesson l
		join module m on m.id = l.module_id
		join course c on c.id = m.course_id
		where l.published and not c.archived
		order by c.position, m.position, l.position`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []FlatLesson
	for rows.Next() {
		var f FlatLesson
		if err := rows.Scan(&f.LessonID, &f.LessonTitle, &f.ModuleTitle, &f.CourseTitle, &f.CourseID); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// UpdateStudentProfile — ученик сам меняет имя и контакты.
func (db *DB) UpdateStudentProfile(ctx context.Context, id int64, name, email, phone string) (*Student, error) {
	s, err := scanStudent(db.QueryRowContext(ctx, `
		update student set name = $2, email = $3, phone = $4 where id = $1
		returning `+studentCols, id, name, email, phone))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}

// SetStudentAvatar — сохраняет URL загруженного аватара (пусто — удалить).
func (db *DB) SetStudentAvatar(ctx context.Context, id int64, avatarURL string) (*Student, error) {
	s, err := scanStudent(db.QueryRowContext(ctx, `
		update student set avatar_url = $2 where id = $1
		returning `+studentCols, id, avatarURL))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return s, err
}
