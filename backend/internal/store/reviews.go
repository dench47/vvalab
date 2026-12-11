// Проверка учителем (open/voice) и прогресс по уроку/ученику.
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// ReviewItem — ответ на ручную проверку: сабмиссия + контекст.
type ReviewItem struct {
	Submission
	StudentName  string          `json:"studentName"`
	LessonTitle  string          `json:"lessonTitle"`
	LessonID     int64           `json:"-"`
	CourseTitle  string          `json:"courseTitle"`
	BlockType    string          `json:"blockType"`
	BlockPayload json.RawMessage `json:"blockPayload"`
	// MediaKind — во вложении: audio (голос) или image (фото работы).
	MediaKind string `json:"mediaKind,omitempty"`
}

func (db *DB) PendingReviews(ctx context.Context) ([]ReviewItem, error) {
	rows, err := db.QueryContext(ctx, `
		select sub.id, sub.student_id, sub.lesson_id, sub.block_id, sub.attempt,
		       sub.answer, sub.media_path, sub.status, sub.score, sub.teacher_comment,
		       sub.created_at, sub.checked_at,
		       st.name, l.title, c.title, b.type, b.payload
		from submission sub
		join student st on st.id = sub.student_id
		join lesson l on l.id = sub.lesson_id
		join module m on m.id = l.module_id
		join course c on c.id = m.course_id
		join block b on b.id = sub.block_id
		where sub.status = 'pending'
		order by sub.created_at, sub.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ReviewItem
	for rows.Next() {
		var it ReviewItem
		var media, comment sql.NullString
		var score sql.NullInt64
		var checked sql.NullTime
		if err := rows.Scan(&it.ID, &it.StudentID, &it.LessonID, &it.BlockID, &it.Attempt,
			&it.Answer, &media, &it.Status, &score, &comment, &it.CreatedAt, &checked,
			&it.StudentName, &it.LessonTitle, &it.CourseTitle, &it.BlockType, &it.BlockPayload); err != nil {
			return nil, err
		}
		it.MediaPath = media.String
		it.MediaKind = mediaKind(it.MediaPath)
		if score.Valid {
			v := int(score.Int64)
			it.Score = &v
		}
		if comment.Valid {
			v := comment.String
			it.TeacherComment = &v
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

// ResetLessonProgress — удалить ответы ученика по уроку (пересдача):
// заодно обнуляем старт таймера, чтобы лимит времени пошёл заново.
func (db *DB) ResetLessonProgress(ctx context.Context, studentID, lessonID int64) (int64, error) {
	tag, err := db.ExecContext(ctx,
		`delete from submission where student_id = $1 and lesson_id = $2`, studentID, lessonID)
	if err != nil {
		return 0, err
	}
	if _, err := db.ExecContext(ctx,
		`delete from lesson_start where student_id = $1 and lesson_id = $2`, studentID, lessonID); err != nil {
		return 0, err
	}
	n, err := tag.RowsAffected()
	return n, err
}

// DeleteSubmissionsByBlock стирает ответы всех учеников по одному упражнению.
// DeleteCommentsByBlock — сброс ответов чистит и комментарии к этому упражнению.
func (db *DB) DeleteCommentsByBlock(ctx context.Context, blockID int64) (int64, error) {
	tag, err := db.ExecContext(ctx, `delete from class_comment where block_id = $1`, blockID)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected()
}

func (db *DB) DeleteSubmissionsByBlock(ctx context.Context, blockID int64) (int64, error) {
	tag, err := db.ExecContext(ctx, `delete from submission where block_id = $1`, blockID)
	if err != nil {
		return 0, err
	}
	return tag.RowsAffected()
}

// DeleteHomeworkDraftsByBlock — сброс ответов чистит и общие черновики
// (эссе/заметки), иначе после «Сбросить ответы» у учителя всплывал старый текст.
func (db *DB) DeleteHomeworkDraftsByBlock(ctx context.Context, blockID int64) error {
	_, err := db.ExecContext(ctx, `delete from homework_draft where block_id = $1`, blockID)
	return err
}

func (db *DB) SubmissionByID(ctx context.Context, id int64) (*Submission, error) {
	var s Submission
	var media, comment sql.NullString
	var score sql.NullInt64
	var checked sql.NullTime
	err := db.QueryRowContext(ctx, `
		select id, student_id, lesson_id, block_id, attempt, answer, media_path,
		       status, score, teacher_comment, created_at, checked_at
		from submission where id = $1`, id).
		Scan(&s.ID, &s.StudentID, &s.LessonID, &s.BlockID, &s.Attempt, &s.Answer,
			&media, &s.Status, &score, &comment, &s.CreatedAt, &checked)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	s.MediaPath = media.String
	if score.Valid {
		v := int(score.Int64)
		s.Score = &v
	}
	if comment.Valid {
		v := comment.String
		s.TeacherComment = &v
	}
	return &s, nil
}

// CheckSubmission ставит оценку и комментарий; только по pending-ответу.
func (db *DB) CheckSubmission(ctx context.Context, id int64, score int, comment string) (*Submission, error) {
	var s Submission
	var media, cmt sql.NullString
	var sc sql.NullInt64
	var checked sql.NullTime
	err := db.QueryRowContext(ctx, `
		update submission
		set status = 'graded', score = $2, teacher_comment = $3, checked_at = now()
		where id = $1 and status = 'pending'
		returning id, student_id, lesson_id, block_id, attempt, answer, media_path,
		          status, score, teacher_comment, created_at, checked_at`,
		id, score, comment).
		Scan(&s.ID, &s.StudentID, &s.LessonID, &s.BlockID, &s.Attempt, &s.Answer,
			&media, &s.Status, &sc, &cmt, &s.CreatedAt, &checked)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	s.MediaPath = media.String
	if sc.Valid {
		v := int(sc.Int64)
		s.Score = &v
	}
	if cmt.Valid {
		v := cmt.String
		s.TeacherComment = &v
	}
	return &s, nil
}

// LessonProgress — прогресс одного ученика в одном уроке.
type LessonProgress struct {
	StudentID   int64  `json:"studentId"`
	StudentName string `json:"studentName"`
	LessonID    int64  `json:"lessonId"`
	LessonTitle string `json:"lessonTitle"`
	ModuleTitle string `json:"moduleTitle"`
	CourseTitle string `json:"courseTitle"`
	Total       int    `json:"total"`
	Done        int    `json:"done"`
	Ok          int    `json:"ok"`
	Pending     int    `json:"pending"`
	// IsHW — урок назначен точечно как домашнее задание (не через курс).
	IsHW bool `json:"isHomework"`
	// AssignedAt — когда задано ДЗ (только для точечных уроков).
	AssignedAt *time.Time `json:"assignedAt,omitempty"`
}

// ProgressByLesson — все ученики с доступом к уроку и их счётчики.
func (db *DB) ProgressByLesson(ctx context.Context, lessonID int64) ([]LessonProgress, error) {
	rows, err := db.QueryContext(ctx, `
		select s.id, s.name, l.title, m.title, c.title,
		  (select count(*) from block b where b.lesson_id = l.id and b.type in `+taskTypes+`
		    and not (b.type = 'essay' and (b.payload->>'answerOnly')::boolean is true)),
		  (select count(distinct sub.block_id) from submission sub where sub.student_id = s.id and sub.lesson_id = l.id),
		  (select count(distinct sub.block_id) from submission sub where sub.student_id = s.id and sub.lesson_id = l.id and sub.status = 'auto_ok'),
		  (select count(distinct sub.block_id) from submission sub where sub.student_id = s.id and sub.lesson_id = l.id and sub.status = 'pending')
		from student s
		cross join lesson l
		join module m on m.id = l.module_id
		join course c on c.id = m.course_id
		where l.id = $1 and s.active and (
		  exists(select 1 from assignment a where a.student_id = s.id and a.lesson_id = l.id)
		  or exists(select 1 from course_access ca where ca.student_id = s.id and ca.course_id = c.id)
		)
		order by lower(s.name)`, lessonID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []LessonProgress
	for rows.Next() {
		var p LessonProgress
		if err := rows.Scan(&p.StudentID, &p.StudentName, &p.LessonTitle, &p.ModuleTitle,
			&p.CourseTitle, &p.Total, &p.Done, &p.Ok, &p.Pending); err != nil {
			return nil, err
		}
		p.LessonID = lessonID
		out = append(out, p)
	}
	return out, rows.Err()
}

// ProgressByStudent — все доступные уроки ученика со счётчиками.
func (db *DB) ProgressByStudent(ctx context.Context, studentID int64) ([]LessonProgress, error) {
	rows, err := db.QueryContext(ctx, `
		select l.id, l.title, m.title, c.title,
		  (select count(*) from block b where b.lesson_id = l.id and b.type in `+taskTypes+`
		    and not (b.type = 'essay' and (b.payload->>'answerOnly')::boolean is true)),
		  (select count(distinct sub.block_id) from submission sub where sub.student_id = $1 and sub.lesson_id = l.id),
		  (select count(distinct sub.block_id) from submission sub where sub.student_id = $1 and sub.lesson_id = l.id and sub.status = 'auto_ok'),
		  (select count(distinct sub.block_id) from submission sub where sub.student_id = $1 and sub.lesson_id = l.id and sub.status = 'pending'),
		  a2.created_at
		from lesson l
		join module m on m.id = l.module_id
		join course c on c.id = m.course_id
		left join assignment a2 on a2.student_id = $1 and a2.lesson_id = l.id
		where l.published and (
		  a2.lesson_id is not null
		  or exists(select 1 from course_access ca where ca.student_id = $1 and ca.course_id = c.id)
		)
		order by c.position, m.position, l.position`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []LessonProgress
	for rows.Next() {
		var p LessonProgress
		var assigned sql.NullTime
		if err := rows.Scan(&p.LessonID, &p.LessonTitle, &p.ModuleTitle, &p.CourseTitle,
			&p.Total, &p.Done, &p.Ok, &p.Pending, &assigned); err != nil {
			return nil, err
		}
		p.StudentID = studentID
		p.IsHW = assigned.Valid
		if assigned.Valid {
			t := assigned.Time
			p.AssignedAt = &t
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// mediaKind — чем является вложение ученика, по расширению файла.
func mediaKind(path string) string {
	switch {
	case strings.HasSuffix(path, ".jpg"), strings.HasSuffix(path, ".jpeg"),
		strings.HasSuffix(path, ".png"), strings.HasSuffix(path, ".webp"):
		return "image"
	case path != "":
		return "audio"
	default:
		return ""
	}
}
