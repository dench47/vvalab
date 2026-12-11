// Уведомления учителю: колокольчик в кабинете (сдача ДЗ и т.п.).
package store

import (
	"context"
	"database/sql"
	"time"
)

type Notification struct {
	ID        int64      `json:"id"`
	Kind      string     `json:"kind"`
	Title     string     `json:"title"`
	Text      string     `json:"text"`
	Link      string     `json:"link"`
	ReadAt    *time.Time `json:"readAt"`
	CreatedAt time.Time  `json:"createdAt"`
}

func (db *DB) InsertNotification(ctx context.Context, teacherID int64, kind, title, text, link string) error {
	_, err := db.ExecContext(ctx, `
		insert into notification (teacher_id, kind, title, text, link)
		values ($1, $2, $3, $4, $5)`, teacherID, kind, title, text, link)
	return err
}

func (db *DB) ListNotifications(ctx context.Context, teacherID int64, limit int) ([]Notification, error) {
	rows, err := db.QueryContext(ctx, `
		select id, kind, title, text, link, read_at, created_at
		from notification where teacher_id = $1
		order by created_at desc, id desc limit $2`, teacherID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Notification
	for rows.Next() {
		var n Notification
		var read sql.NullTime
		if err := rows.Scan(&n.ID, &n.Kind, &n.Title, &n.Text, &n.Link, &read, &n.CreatedAt); err != nil {
			return nil, err
		}
		if read.Valid {
			v := read.Time
			n.ReadAt = &v
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (db *DB) UnreadNotificationCount(ctx context.Context, teacherID int64) (int, error) {
	var n int
	err := db.QueryRowContext(ctx, `
		select count(*) from notification where teacher_id = $1 and read_at is null`, teacherID).Scan(&n)
	return n, err
}

func (db *DB) MarkNotificationRead(ctx context.Context, teacherID, id int64) error {
	_, err := db.ExecContext(ctx, `
		update notification set read_at = now()
		where id = $1 and teacher_id = $2 and read_at is null`, id, teacherID)
	return err
}

func (db *DB) MarkAllNotificationsRead(ctx context.Context, teacherID int64) error {
	_, err := db.ExecContext(ctx, `
		update notification set read_at = now()
		where teacher_id = $1 and read_at is null`, teacherID)
	return err
}
