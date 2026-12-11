package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type ClassLessonFinish struct {
	Rating     int       `json:"rating"`
	FinishedAt time.Time `json:"finishedAt"`
}

func (db *DB) FinishClassLesson(ctx context.Context, classID, lessonID int64, rating int) (*ClassLessonFinish, error) {
	f := &ClassLessonFinish{}
	err := db.QueryRowContext(ctx, `
		insert into class_lesson_finish (class_id, lesson_id, rating)
		values ($1, $2, $3)
		on conflict (class_id, lesson_id) do update set rating = excluded.rating, finished_at = now()
		returning rating, finished_at`, classID, lessonID, rating).Scan(&f.Rating, &f.FinishedAt)
	if err != nil {
		return nil, err
	}
	return f, nil
}

func (db *DB) GetClassLessonFinish(ctx context.Context, classID, lessonID int64) (*ClassLessonFinish, error) {
	f := &ClassLessonFinish{}
	err := db.QueryRowContext(ctx, `select rating, finished_at from class_lesson_finish where class_id = $1 and lesson_id = $2`, classID, lessonID).Scan(&f.Rating, &f.FinishedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return f, nil
}

func (db *DB) DeleteClassLessonFinish(ctx context.Context, classID, lessonID int64) error {
	_, err := db.ExecContext(ctx, `delete from class_lesson_finish where class_id = $1 and lesson_id = $2`, classID, lessonID)
	return err
}
