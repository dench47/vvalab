// Переписка ученик↔учитель.
package store

import (
	"context"
	"time"
)

type Message struct {
	ID        int64     `json:"id"`
	StudentID int64     `json:"studentId"`
	Sender    string    `json:"sender"` // teacher|student
	Text      string    `json:"text"`
	CreatedAt time.Time `json:"createdAt"`
}

// ListStudentMessages — тред ученика; markReader помечает прочитанными
// сообщения противоположной стороны.
func (db *DB) ListStudentMessages(ctx context.Context, studentID int64, reader string) ([]Message, error) {
	rows, err := db.QueryContext(ctx, `
		select id, student_id, sender, text, created_at
		from message where student_id = $1 order by created_at, id`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Message
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.StudentID, &m.Sender, &m.Text, &m.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// прочитано получателем: учитель читает сообщения ученика и наоборот
	col, from := "read_by_teacher", "student"
	if reader == "student" {
		col, from = "read_by_student", "teacher"
	}
	_, err = db.ExecContext(ctx, `
		update message set `+col+` = true
		where student_id = $1 and sender = $2`, studentID, from)
	return out, err
}

// SendMessage — новое сообщение в тред.
func (db *DB) SendMessage(ctx context.Context, studentID int64, sender, text string) (*Message, error) {
	m := &Message{}
	err := db.QueryRowContext(ctx, `
		insert into message (student_id, sender, text) values ($1, $2, $3)
		returning id, student_id, sender, text, created_at`, studentID, sender, text).
		Scan(&m.ID, &m.StudentID, &m.Sender, &m.Text, &m.CreatedAt)
	if err != nil {
		return nil, err
	}
	return m, nil
}

// UnreadMessagesForTeacher — сколько непрочитанных сообщений от учеников всего.
func (db *DB) UnreadMessagesForTeacher(ctx context.Context) (int, error) {
	var n int
	err := db.QueryRowContext(ctx,
		`select count(*) from message where sender = 'student' and not read_by_teacher`).Scan(&n)
	return n, err
}

// UnreadMessagesForStudent — непрочитанные ответы учителя ученику.
func (db *DB) UnreadMessagesForStudent(ctx context.Context, studentID int64) (int, error) {
	var n int
	err := db.QueryRowContext(ctx, `
		select count(*) from message
		where student_id = $1 and sender = 'teacher' and not read_by_student`, studentID).Scan(&n)
	return n, err
}

// ThreadInfo — сводка треда для списка переписки учителя.
type ThreadInfo struct {
	StudentID int64     `json:"studentId"`
	Unread    int       `json:"unread"`
	Last      *Message  `json:"last"`
}

// TeacherThreads — по треду на каждого ученика: непрочитанные + последнее сообщение.
func (db *DB) TeacherThreads(ctx context.Context) ([]ThreadInfo, error) {
	// последнее сообщение каждого треда
	lastRows, err := db.QueryContext(ctx, `
		select distinct on (student_id) student_id, id, student_id, sender, text, created_at
		from message order by student_id, created_at desc, id desc`)
	if err != nil {
		return nil, err
	}
	last := map[int64]*Message{}
	for lastRows.Next() {
		var sid int64
		m := &Message{}
		if err := lastRows.Scan(&sid, &m.ID, &m.StudentID, &m.Sender, &m.Text, &m.CreatedAt); err != nil {
			lastRows.Close()
			return nil, err
		}
		last[sid] = m
	}
	lastRows.Close()
	if err := lastRows.Err(); err != nil {
		return nil, err
	}

	// непрочитанные от учеников
	unreadRows, err := db.QueryContext(ctx, `
		select student_id, count(*) from message
		where sender = 'student' and not read_by_teacher
		group by student_id`)
	if err != nil {
		return nil, err
	}
	defer unreadRows.Close()
	unread := map[int64]int{}
	for unreadRows.Next() {
		var sid int64
		var n int
		if err := unreadRows.Scan(&sid, &n); err != nil {
			return nil, err
		}
		unread[sid] = n
	}
	if err := unreadRows.Err(); err != nil {
		return nil, err
	}

	ids := map[int64]bool{}
	for id := range last {
		ids[id] = true
	}
	out := []ThreadInfo{}
	for id := range ids {
		out = append(out, ThreadInfo{StudentID: id, Unread: unread[id], Last: last[id]})
	}
	return out, nil
}
