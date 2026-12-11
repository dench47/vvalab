package store

import (
	"context"
	"database/sql"
	"errors"
)

type LessonZoom struct {
	MeetingID     string `json:"meetingId"`
	MeetingNumber string `json:"meetingNumber"`
	Password      string `json:"password"`
	JoinURL       string `json:"joinUrl"`
}

// LessonZoomURL — сохранённая ссылка на встречу Zoom для урока.
func (db *DB) LessonZoomURL(ctx context.Context, lessonID int64) (string, error) {
	var url string
	err := db.QueryRowContext(ctx, `select join_url from lesson_zoom where lesson_id = $1`, lessonID).Scan(&url)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return url, err
}

// GetLessonZoom — встреча и данные для Meeting SDK.
func (db *DB) GetLessonZoom(ctx context.Context, lessonID int64) (*LessonZoom, error) {
	z := &LessonZoom{}
	err := db.QueryRowContext(ctx, `
		select meeting_id, meeting_number, password, join_url
		from lesson_zoom where lesson_id = $1`, lessonID).
		Scan(&z.MeetingID, &z.MeetingNumber, &z.Password, &z.JoinURL)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return z, nil
}

// SaveLessonZoom — сохраняет созданную встречу (повторно не плодит дубли).
func (db *DB) SaveLessonZoom(ctx context.Context, lessonID int64, meetingID, joinURL, meetingNumber, password string) error {
	_, err := db.ExecContext(ctx, `
		insert into lesson_zoom (lesson_id, meeting_id, join_url, meeting_number, password)
		values ($1, $2, $3, $4, $5)
		on conflict (lesson_id) do update set
			meeting_id = excluded.meeting_id,
			join_url = excluded.join_url,
			meeting_number = excluded.meeting_number,
			password = excluded.password`,
		lessonID, meetingID, joinURL, meetingNumber, password)
	return err
}
