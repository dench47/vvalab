// Заявки «стать учеником» с витрины.
package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type Application struct {
	ID        int64      `json:"id"`
	Name      string     `json:"name"`
	Contact   string     `json:"contact"`
	Note      string     `json:"note"`
	Status    string     `json:"status"` // new|accepted|declined
	StudentID *int64     `json:"studentId"`
	CreatedAt time.Time  `json:"createdAt"`
}

const applicationCols = `id, name, contact, note, status, student_id, created_at`

func scanApplication(row interface{ Scan(...any) error }) (*Application, error) {
	a := &Application{}
	var studentID sql.NullInt64
	if err := row.Scan(&a.ID, &a.Name, &a.Contact, &a.Note, &a.Status, &studentID, &a.CreatedAt); err != nil {
		return nil, err
	}
	if studentID.Valid {
		v := studentID.Int64
		a.StudentID = &v
	}
	return a, nil
}

func (db *DB) CreateApplication(ctx context.Context, name, contact, note string) (*Application, error) {
	a, err := scanApplication(db.QueryRowContext(ctx, `
		insert into application (name, contact, note) values ($1, $2, $3)
		returning `+applicationCols, name, contact, note))
	if err != nil {
		return nil, err
	}
	return a, nil
}

// ListApplications — сверху новые, принятые/отклонённые поджимаются вниз списка.
func (db *DB) ListApplications(ctx context.Context) ([]Application, error) {
	rows, err := db.QueryContext(ctx, `
		select `+applicationCols+` from application
		order by (status = 'new') desc, created_at desc, id desc`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Application
	for rows.Next() {
		a, err := scanApplication(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

func (db *DB) ApplicationByID(ctx context.Context, id int64) (*Application, error) {
	a, err := scanApplication(db.QueryRowContext(ctx,
		`select `+applicationCols+` from application where id = $1`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return a, err
}

// SetApplicationStatus — отметить заявку; accepted связывает с созданным учеником.
func (db *DB) SetApplicationStatus(ctx context.Context, id int64, status string, studentID int64) (bool, error) {
	var sid any
	if studentID > 0 {
		sid = studentID
	}
	tag, err := db.ExecContext(ctx, `
		update application set status = $2, student_id = $3 where id = $1 and status = 'new'`,
		id, status, sid)
	if err != nil {
		return false, err
	}
	n, err := tag.RowsAffected()
	return n > 0, err
}

func (db *DB) NewApplicationCount(ctx context.Context) (int, error) {
	var n int
	err := db.QueryRowContext(ctx,
		`select count(*) from application where status = 'new'`).Scan(&n)
	return n, err
}
