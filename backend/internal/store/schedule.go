// Расписание занятий учителя.
package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type ScheduleSlot struct {
	ID        int64     `json:"id"`
	Title     string    `json:"title"`
	StartsAt  time.Time `json:"startsAt"`
	Minutes   int       `json:"minutes"`
	StudentID *int64    `json:"studentId"`
	Student   *string   `json:"student"` // имя для отображения
	LinkURL   string    `json:"linkUrl"`
	Note      string    `json:"note"`
}

const slotCols = `s.id, s.title, s.starts_at, s.minutes, s.student_id, st.name, s.link_url, s.note`

func scanSlot(row interface{ Scan(...any) error }) (*ScheduleSlot, error) {
	var sl ScheduleSlot
	var student sql.NullString
	if err := row.Scan(&sl.ID, &sl.Title, &sl.StartsAt, &sl.Minutes, &sl.StudentID,
		&student, &sl.LinkURL, &sl.Note); err != nil {
		return nil, err
	}
	if student.Valid {
		v := student.String
		sl.Student = &v
	}
	return &sl, nil
}

// ListSchedule: upcoming — неокончившиеся (от текущего момента), past — прошедшие.
func (db *DB) ListSchedule(ctx context.Context, now time.Time, upcoming bool) ([]ScheduleSlot, error) {
	op, order := ">=", "asc"
	if !upcoming {
		op, order = "<", "desc"
	}
	rows, err := db.QueryContext(ctx, `
		select `+slotCols+`
		from schedule_slot s
		left join student st on st.id = s.student_id
		where s.starts_at + (s.minutes || ' minutes')::interval `+op+` $1
		order by s.starts_at `+order, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ScheduleSlot
	for rows.Next() {
		sl, err := scanSlot(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *sl)
	}
	return out, rows.Err()
}

func (db *DB) SlotByID(ctx context.Context, id int64) (*ScheduleSlot, error) {
	sl, err := scanSlot(db.QueryRowContext(ctx, `
		select `+slotCols+`
		from schedule_slot s left join student st on st.id = s.student_id
		where s.id = $1`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return sl, nil
}

func (db *DB) CreateSlot(ctx context.Context, slot *ScheduleSlot) (*ScheduleSlot, error) {
	var student any
	if slot.StudentID != nil {
		student = *slot.StudentID
	}
	var id int64
	err := db.QueryRowContext(ctx, `
		insert into schedule_slot (title, starts_at, minutes, student_id, link_url, note)
		values ($1, $2, $3, $4, $5, $6) returning id`,
		slot.Title, slot.StartsAt, slot.Minutes, student, slot.LinkURL, slot.Note).Scan(&id)
	if err != nil {
		return nil, err
	}
	return db.SlotByID(ctx, id)
}

func (db *DB) UpdateSlot(ctx context.Context, id int64, slot *ScheduleSlot) (*ScheduleSlot, error) {
	var student any
	if slot.StudentID != nil {
		student = *slot.StudentID
	}
	tag, err := db.ExecContext(ctx, `
		update schedule_slot set title=$2, starts_at=$3, minutes=$4, student_id=$5, link_url=$6, note=$7
		where id = $1`,
		id, slot.Title, slot.StartsAt, slot.Minutes, student, slot.LinkURL, slot.Note)
	if err != nil {
		return nil, err
	}
	if affected, _ := tag.RowsAffected(); affected == 0 {
		return nil, nil
	}
	return db.SlotByID(ctx, id)
}

func (db *DB) DeleteSlot(ctx context.Context, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from schedule_slot where id = $1`, id)
	if err != nil {
		return false, err
	}
	affected, err := tag.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}
