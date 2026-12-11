// Классы: комнаты, участники, закреплённый урок и присутствие.
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

type Class struct {
	ID                int64     `json:"id"`
	TeacherID         int64     `json:"teacherId"`
	TeacherInRoom     bool      `json:"teacherInRoom"`
	Name              string    `json:"name"`
	Code              string    `json:"code"`
	Kind              string    `json:"kind"`
	PinnedLessonID    *int64    `json:"pinnedLessonId"`
	PinnedLessonTitle string    `json:"pinnedLessonTitle"`
	StudentsCount     int       `json:"studentsCount"`
	CreatedAt         time.Time `json:"createdAt"`
}

type ClassStudent struct {
	StudentID int64      `json:"studentId"`
	Name      string     `json:"name"`
	Token     string     `json:"token"`
	InRoom    bool       `json:"inRoom"`
	Online    bool       `json:"online"`
	LastSeen  *time.Time `json:"lastSeen"`
}

type ClassComment struct {
	ID           int64     `json:"id"`
	StudentID    int64     `json:"studentId"`
	BlockID      int64     `json:"blockId"`
	TargetID     string    `json:"targetId"`
	Body         string    `json:"body"`
	AuthorRole   string    `json:"authorRole"` // teacher | student
	AuthorID     int64     `json:"authorId"`   // id учителя или ученика
	AuthorName   string    `json:"authorName"`
	AudioURL     string    `json:"audioUrl,omitempty"`
	AudioSeconds int       `json:"audioSeconds,omitempty"`
	CreatedAt    time.Time `json:"createdAt"`
}

type ClassTeacher struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	BrandName string `json:"brandName"`
	Email     string `json:"email"`
}

type ClassRoom struct {
	// уроки, которые прикрепляли к классу (для значков в «Другом уроке»)
	AttachedLessonIDs []int64         `json:"attachedLessonIds"`
	Class             Class           `json:"class"`
	Teacher           *ClassTeacher   `json:"teacher"`
	Lesson            *Lesson         `json:"lesson"`
	ZoomURL           string          `json:"zoomUrl"`
	ZoomSDK           json.RawMessage `json:"zoomSdk,omitempty"`
	Blocks            []Block         `json:"blocks"`
	Students          []ClassStudent  `json:"students"`
	Submissions       []Submission    `json:"submissions"`
	Comments          []ClassComment  `json:"comments"`
}

const classCols = `c.id, c.teacher_id, exists(select 1 from class_room_client rc where rc.class_id = c.id and rc.role = 'teacher' and rc.seen > now() - interval '45 seconds'), c.name, c.code, c.kind, c.pinned_lesson_id,
	coalesce(l.title, ''), (select count(*) from class_student cs where cs.class_id = c.id), c.created_at`

func scanClass(row interface{ Scan(...any) error }) (*Class, error) {
	c := &Class{}
	var pinned sql.NullInt64
	if err := row.Scan(&c.ID, &c.TeacherID, &c.TeacherInRoom, &c.Name, &c.Code, &c.Kind, &pinned, &c.PinnedLessonTitle, &c.StudentsCount, &c.CreatedAt); err != nil {
		return nil, err
	}
	if pinned.Valid {
		v := pinned.Int64
		c.PinnedLessonID = &v
	}
	return c, nil
}

func (db *DB) ListClasses(ctx context.Context, teacherID int64) ([]Class, error) {
	rows, err := db.QueryContext(ctx, `
		select `+classCols+`
		from class c left join lesson l on l.id = c.pinned_lesson_id
		where c.teacher_id = $1 order by c.id desc`, teacherID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Class
	for rows.Next() {
		c, err := scanClass(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

func (db *DB) GetClass(ctx context.Context, teacherID, id int64) (*Class, error) {
	c, err := scanClass(db.QueryRowContext(ctx, `
		select `+classCols+`
		from class c left join lesson l on l.id = c.pinned_lesson_id
		where c.id = $1 and c.teacher_id = $2`, id, teacherID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return c, err
}

func (db *DB) CreateClass(ctx context.Context, teacherID int64, name, kind string) (*Class, error) {
	if kind != "group" && kind != "marathon" {
		kind = "individual"
	}
	for range 5 {
		code, err := NewEntryCode()
		if err != nil {
			return nil, err
		}
		c, err := scanClass(db.QueryRowContext(ctx, `
			insert into class (teacher_id, name, code, kind) values ($1, $2, $3, $4)
			returning id, teacher_id, false, name, code, kind, pinned_lesson_id, '', 0, created_at`, teacherID, name, code, kind))
		if err == nil {
			return c, nil
		}
		// маловероятная коллизия кода
	}
	return nil, errors.New("не удалось создать класс")
}

func (db *DB) RenameClass(ctx context.Context, teacherID, id int64, name string) (*Class, error) {
	_, err := db.ExecContext(ctx, `update class set name = $3 where id = $1 and teacher_id = $2`, id, teacherID, name)
	if err != nil {
		return nil, err
	}
	return db.GetClass(ctx, teacherID, id)
}

func (db *DB) DeleteClass(ctx context.Context, teacherID, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from class where id = $1 and teacher_id = $2`, id, teacherID)
	if err != nil {
		return false, err
	}
	n, _ := tag.RowsAffected()
	return n > 0, nil
}

func (db *DB) ClassStudents(ctx context.Context, classID int64) ([]ClassStudent, error) {
	rows, err := db.QueryContext(ctx, `
		select s.id, s.name, s.token,
		       exists(select 1 from class_room_client rc where rc.class_id = cs.class_id and rc.role = 'student' and rc.user_id = s.id and rc.seen > now() - interval '45 seconds'),
		       coalesce(p.last_seen > now() - interval '90 seconds', false),
		       p.last_seen
		from class_student cs
		join student s on s.id = cs.student_id
		left join class_presence p on p.class_id = cs.class_id and p.student_id = s.id
		where cs.class_id = $1
		order by lower(s.name), s.id`, classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ClassStudent
	for rows.Next() {
		var s ClassStudent
		var seen sql.NullTime
		if err := rows.Scan(&s.StudentID, &s.Name, &s.Token, &s.InRoom, &s.Online, &seen); err != nil {
			return nil, err
		}
		if seen.Valid {
			t := seen.Time
			s.LastSeen = &t
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (db *DB) AddClassStudents(ctx context.Context, classID int64, ids []int64) error {
	return withTx(ctx, db, func(tx *sql.Tx) error {
		for _, id := range ids {
			if _, err := tx.ExecContext(ctx, `
				insert into class_student (class_id, student_id) values ($1, $2)
				on conflict do nothing`, classID, id); err != nil {
				return err
			}
		}
		return nil
	})
}

func (db *DB) RemoveClassStudent(ctx context.Context, classID, studentID int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from class_student where class_id = $1 and student_id = $2`, classID, studentID)
	if err != nil {
		return false, err
	}
	n, _ := tag.RowsAffected()
	return n > 0, nil
}

// PinClassLesson закрепляет опубликованный урок за классом.
func (db *DB) PinClassLesson(ctx context.Context, teacherID, classID, lessonID int64) error {
	var ok bool
	if err := db.QueryRowContext(ctx, `
		select exists(select 1 from lesson where id = $1 and published)`, lessonID).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return sql.ErrNoRows
	}
	if _, err := db.ExecContext(ctx, `
		update class set pinned_lesson_id = $3 where id = $1 and teacher_id = $2`, classID, teacherID, lessonID); err != nil {
		return err
	}
	// запомнили, что этот урок прикрепляли к классу: он остаётся «нормальным» в списке
	_, err := db.ExecContext(ctx, `
		insert into class_lesson (class_id, lesson_id) values ($1, $2)
		on conflict do nothing`, classID, lessonID)
	return err
}

func (db *DB) UnpinClassLesson(ctx context.Context, teacherID, classID int64) error {
	_, err := db.ExecContext(ctx, `
		update class set pinned_lesson_id = null where id = $1 and teacher_id = $2`, classID, teacherID)
	return err
}

// ClassIDsByLesson — классы, у которых закреплён урок (для рассылки по классу).
func (db *DB) ClassIDsByLesson(ctx context.Context, lessonID int64) ([]int64, error) {
	rows, err := db.QueryContext(ctx, `
		select id from class where pinned_lesson_id = $1 order by id`, lessonID)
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

// ClassTeacherID — владелец класса (адресат уведомлений).
func (db *DB) ClassTeacherID(ctx context.Context, classID int64) (int64, error) {
	var tid int64
	err := db.QueryRowContext(ctx, `select teacher_id from class where id = $1`, classID).Scan(&tid)
	return tid, err
}

func (db *DB) StudentClasses(ctx context.Context, studentID int64) ([]Class, error) {
	rows, err := db.QueryContext(ctx, `
		select c.id, c.teacher_id, exists(select 1 from class_room_client rc where rc.class_id = c.id and rc.role = 'teacher' and rc.seen > now() - interval '45 seconds'), c.name, c.code, c.kind, c.pinned_lesson_id, coalesce(l.title, ''),
		       (select count(*) from class_student x where x.class_id = c.id), c.created_at
		from class c
		join class_student cs on cs.class_id = c.id
		left join lesson l on l.id = c.pinned_lesson_id
		where cs.student_id = $1 order by c.id desc`, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Class
	for rows.Next() {
		c, err := scanClass(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

func (db *DB) IsClassMember(ctx context.Context, classID, studentID int64) (bool, error) {
	var ok bool
	err := db.QueryRowContext(ctx, `
		select exists(select 1 from class_student where class_id = $1 and student_id = $2)`,
		classID, studentID).Scan(&ok)
	return ok, err
}

func (db *DB) ClassByID(ctx context.Context, classID int64) (*Class, error) {
	c, err := scanClass(db.QueryRowContext(ctx, `
		select `+classCols+`
		from class c left join lesson l on l.id = c.pinned_lesson_id
		where c.id = $1`, classID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return c, err
}

// TouchTeacherPresence — учитель открыл комнату класса.
func (db *DB) TouchTeacherPresence(ctx context.Context, classID int64) error {
	_, err := db.ExecContext(ctx, `update class set teacher_seen = now() where id = $1`, classID)
	return err
}

// ClearTeacherPresence — учитель вышел из комнаты класса.
func (db *DB) ClearTeacherPresence(ctx context.Context, classID int64) error {
	_, err := db.ExecContext(ctx, `update class set teacher_seen = null where id = $1`, classID)
	return err
}

func (db *DB) TouchPresence(ctx context.Context, classID, studentID int64, inRoom bool) error {
	// room_seen — отдельная метка «открыта комната класса»: обычные heartbeat'ы
	// других страниц её не продлевают, иначе ученик «вечно в классе».
	_, err := db.ExecContext(ctx, `
		insert into class_presence (class_id, student_id, last_seen, in_room, room_seen)
		values ($1, $2, now(), $3, case when $3 then now() else null end)
		on conflict (class_id, student_id)
		do update set last_seen = now(), in_room = excluded.in_room, room_seen = excluded.room_seen`,
		classID, studentID, inRoom)
	return err
}

// EnterRoomClient — устройство/вкладка вошла в комнату класса.
func (db *DB) EnterRoomClient(ctx context.Context, classID int64, role string, userID int64, clientID string) error {
	_, err := db.ExecContext(ctx, `
		insert into class_room_client (class_id, role, user_id, client_id, seen)
		values ($1, $2, $3, $4, now())
		on conflict (class_id, role, user_id, client_id) do update set seen = now()`,
		classID, role, userID, clientID)
	return err
}

// LeaveRoomClient — устройство/вкладка вышла из комнаты.
func (db *DB) LeaveRoomClient(ctx context.Context, classID int64, role string, userID int64, clientID string) error {
	_, err := db.ExecContext(ctx, `
		delete from class_room_client
		where class_id = $1 and role = $2 and user_id = $3 and client_id = $4`,
		classID, role, userID, clientID)
	return err
}

// TeacherInRoom — есть ли у класса живой клиент учителя.
func (db *DB) TeacherInRoom(ctx context.Context, classID int64) bool {
	var ok bool
	_ = db.QueryRowContext(ctx, `
		select exists(select 1 from class_room_client
		where class_id = $1 and role = 'teacher' and seen > now() - interval '45 seconds')`,
		classID).Scan(&ok)
	return ok
}

// StudentInRoom — есть ли у ученика живой клиент в комнате класса.
func (db *DB) StudentInRoom(ctx context.Context, classID, studentID int64) bool {
	var ok bool
	_ = db.QueryRowContext(ctx, `
		select exists(select 1 from class_room_client
		where class_id = $1 and role = 'student' and user_id = $2 and seen > now() - interval '45 seconds')`,
		classID, studentID).Scan(&ok)
	return ok
}

func (db *DB) LeaveRoom(ctx context.Context, classID, studentID int64) error {
	_, err := db.ExecContext(ctx, `
		update class_presence set in_room = false, room_seen = null, last_seen = now()
		where class_id = $1 and student_id = $2`, classID, studentID)
	return err
}

func (db *DB) ClassRoom(ctx context.Context, classID int64, asTeacher bool, studentID int64) (*ClassRoom, error) {
	room, err := db.classRoomInner(ctx, classID, asTeacher, studentID)
	if err != nil || room == nil {
		return room, err
	}
	if ids, err := db.ClassLessonIDs(ctx, classID); err == nil {
		room.AttachedLessonIDs = ids
	}
	return room, nil
}

func (db *DB) classRoomInner(ctx context.Context, classID int64, asTeacher bool, studentID int64) (*ClassRoom, error) {
	c, err := db.ClassByID(ctx, classID)
	if err != nil || c == nil {
		return nil, err
	}
	room := &ClassRoom{Class: *c, Blocks: []Block{}, Students: []ClassStudent{}, Submissions: []Submission{}, Comments: []ClassComment{}}
	// учитель класса: нужен ученику, чтобы в окне «Пользователи» были имя, ID и почта
	if c.TeacherID > 0 {
		var t ClassTeacher
		if err := db.QueryRowContext(ctx, `select id, coalesce(nullif(brand_name,''), nullif(name,''), email), coalesce(brand_name,''), email from teacher where id = $1`, c.TeacherID).Scan(&t.ID, &t.Name, &t.BrandName, &t.Email); err == nil {
			room.Teacher = &t
		}
	}
	if c.PinnedLessonID == nil {
		return room, nil
	}
	lesson, blocks, err := db.StudentLessonRaw(ctx, *c.PinnedLessonID)
	if err != nil {
		return nil, err
	}
	room.Lesson = lesson
	room.Blocks = blocks
	if lesson != nil {
		if u, _ := db.LessonZoomURL(ctx, lesson.ID); u != "" {
			room.ZoomURL = u
		}
	}
	students, err := db.ClassStudents(ctx, classID)
	if err != nil {
		return nil, err
	}
	room.Students = students
	if room.Students == nil {
		room.Students = []ClassStudent{}
	}

	args := []any{*c.PinnedLessonID}
	where := "s.lesson_id = $1"
	if !asTeacher {
		where += " and s.student_id = $2"
		args = append(args, studentID)
	} else {
		where += " and s.student_id in (select student_id from class_student where class_id = $2)"
		args = append(args, classID)
	}
	rows, err := db.QueryContext(ctx, `
		select s.id, s.student_id, s.lesson_id, s.block_id, s.attempt, s.is_teacher, s.answer, s.field_results,
		       s.media_path, s.status, s.score, s.teacher_comment, s.created_at, s.checked_at, s.focus_field
		from submission s where `+where+` order by s.student_id, s.block_id, s.created_at, s.id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		sub, err := scanClassSubmission(rows)
		if err != nil {
			return nil, err
		}
		room.Submissions = append(room.Submissions, *sub)
	}
	if !asTeacher {
		for i := range room.Blocks {
			room.Blocks[i].Answer = nil // ответы ученику не отдаются
		}
	}
	comments, err := db.ListClassComments(ctx, classID, studentID, asTeacher)
	if err != nil {
		return nil, err
	}
	room.Comments = comments
	if room.Comments == nil {
		room.Comments = []ClassComment{}
	}
	if room.Submissions == nil {
		room.Submissions = []Submission{}
	}
	return room, rows.Err()
}

func scanClassSubmission(row interface{ Scan(...any) error }) (*Submission, error) {
	var s Submission
	var media, comment sql.NullString
	var fieldResults []byte
	var score sql.NullInt64
	var checked sql.NullTime
	var focus sql.NullInt64
	if err := row.Scan(&s.ID, &s.StudentID, &s.LessonID, &s.BlockID, &s.Attempt, &s.IsTeacher, &s.Answer, &fieldResults,
		&media, &s.Status, &score, &comment, &s.CreatedAt, &checked, &focus); err != nil {
		return nil, err
	}
	if focus.Valid {
		v := int(focus.Int64)
		s.FocusField = &v
	}
	s.FieldResults = fieldResults
	s.MediaPath = media.String
	if score.Valid {
		v := int(score.Int64)
		s.Score = &v
	}
	if comment.Valid {
		v := comment.String
		s.TeacherComment = &v
	}
	if checked.Valid {
		v := checked.Time
		s.CheckedAt = &v
	}
	return &s, nil
}

func (db *DB) StudentLessonRaw(ctx context.Context, lessonID int64) (*Lesson, []Block, error) {
	l, err := db.GetLesson(ctx, lessonID)
	if err != nil || l == nil {
		return nil, nil, err
	}
	blocks, err := db.ListBlocks(ctx, lessonID)
	return &l.Lesson, blocks, err
}

func (db *DB) ListClassComments(ctx context.Context, classID, studentID int64, asTeacher bool) ([]ClassComment, error) {
	where := "c.class_id = $1"
	args := []any{classID}
	if !asTeacher {
		where += " and c.student_id = $2"
		args = append(args, studentID)
	}
	rows, err := db.QueryContext(ctx, `
		select c.id, c.student_id, c.block_id, c.target_id, c.body, c.created_at,
		       c.author_role, c.student_author_id, c.audio_url, c.audio_seconds,
		       coalesce(nullif(t.brand_name,''), nullif(t.name,''), t.email, 'Преподаватель') as teacher_name,
		       coalesce(s2.name, '') as student_name
		from class_comment c
		left join teacher t on t.id = c.teacher_id
		left join student s2 on s2.id = c.student_author_id
		where `+where+` order by c.id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ClassComment
	for rows.Next() {
		var c ClassComment
		var teacherName, studentName string
		if err := rows.Scan(&c.ID, &c.StudentID, &c.BlockID, &c.TargetID, &c.Body, &c.CreatedAt,
			&c.AuthorRole, &c.AuthorID, &c.AudioURL, &c.AudioSeconds, &teacherName, &studentName); err != nil {
			return nil, err
		}
		if c.AuthorRole == "student" {
			c.AuthorName = studentName
		} else {
			c.AuthorName = teacherName
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

func (db *DB) AddClassComment(ctx context.Context, classID, studentID, blockID int64, targetID, body, audioURL string, audioSeconds int, teacherID int64) (*ClassComment, error) {
	var c ClassComment
	err := db.QueryRowContext(ctx, `
		insert into class_comment (class_id, student_id, block_id, target_id, teacher_id, body, author_role, audio_url, audio_seconds)
		values ($1,$2,$3,$4,$5,$6,'teacher',$7,$8)
		returning id, student_id, block_id, target_id, body, created_at, author_role, audio_url, audio_seconds`,
		classID, studentID, blockID, targetID, teacherID, body, audioURL, audioSeconds).
		Scan(&c.ID, &c.StudentID, &c.BlockID, &c.TargetID, &c.Body, &c.CreatedAt, &c.AuthorRole, &c.AudioURL, &c.AudioSeconds)
	return &c, err
}

// AddStudentComment — комментарий ученика к полю задания (текст или голос).
func (db *DB) AddStudentComment(ctx context.Context, classID, studentID, blockID int64, targetID, body, audioURL string, audioSeconds int, teacherID int64) (*ClassComment, error) {
	var c ClassComment
	err := db.QueryRowContext(ctx, `
		insert into class_comment (class_id, student_id, block_id, target_id, teacher_id, body, author_role, student_author_id, audio_url, audio_seconds)
		values ($1,$2,$3,$4,$5,$6,'student',$2,$7,$8)
		returning id, student_id, block_id, target_id, body, created_at, author_role, audio_url, audio_seconds`,
		classID, studentID, blockID, targetID, teacherID, body, audioURL, audioSeconds).
		Scan(&c.ID, &c.StudentID, &c.BlockID, &c.TargetID, &c.Body, &c.CreatedAt, &c.AuthorRole, &c.AudioURL, &c.AudioSeconds)
	return &c, err
}

type ClassHomework struct {
	ID             int64           `json:"id"`
	ClassID        int64           `json:"classId"`
	StudentID      int64           `json:"studentId"`
	StudentName    string          `json:"studentName"`
	LessonID       int64           `json:"lessonId"`
	LessonTitle    string          `json:"lessonTitle"`
	BlockIDs       json.RawMessage `json:"blockIds"`
	Status         string          `json:"status"`
	SubmittedAt    *time.Time      `json:"submittedAt"`
	ReviewedAt     *time.Time      `json:"reviewedAt"`
	CreatedAt      time.Time       `json:"createdAt"`
	TimerSeconds   int             `json:"timerSeconds"`
	TimerStartedAt *time.Time      `json:"timerStartedAt"`
}

func (db *DB) ListClassHomework(ctx context.Context, classID int64) ([]ClassHomework, error) {
	rows, err := db.QueryContext(ctx, `
		select h.id, h.class_id, h.student_id, s.name, h.lesson_id, l.title, h.block_ids, h.status,
		       h.submitted_at, h.reviewed_at, h.created_at, h.timer_seconds, h.timer_started_at
		from class_homework h join student s on s.id = h.student_id join lesson l on l.id = h.lesson_id
		where h.class_id = $1 order by h.sort_order desc, h.id desc`, classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ClassHomework{}
	for rows.Next() {
		var h ClassHomework
		var sub, rev, tst sql.NullTime
		if err := rows.Scan(&h.ID, &h.ClassID, &h.StudentID, &h.StudentName, &h.LessonID, &h.LessonTitle, &h.BlockIDs,
			&h.Status, &sub, &rev, &h.CreatedAt, &h.TimerSeconds, &tst); err != nil {
			return nil, err
		}
		if sub.Valid {
			t := sub.Time
			h.SubmittedAt = &t
		}
		if rev.Valid {
			t := rev.Time
			h.ReviewedAt = &t
		}
		if tst.Valid {
			t := tst.Time
			h.TimerStartedAt = &t
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

func (db *DB) StudentClassHomework(ctx context.Context, classID, studentID int64) ([]ClassHomework, error) {
	rows, err := db.QueryContext(ctx, `
		select h.id, h.class_id, h.student_id, s.name, h.lesson_id, l.title, h.block_ids, h.status,
		       h.submitted_at, h.reviewed_at, h.created_at, h.timer_seconds, h.timer_started_at
		from class_homework h join student s on s.id = h.student_id join lesson l on l.id = h.lesson_id
		where h.class_id = $1 and h.student_id = $2 order by h.sort_order desc, h.id desc`, classID, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ClassHomework{}
	for rows.Next() {
		var h ClassHomework
		var sub, rev, tst sql.NullTime
		if err := rows.Scan(&h.ID, &h.ClassID, &h.StudentID, &h.StudentName, &h.LessonID, &h.LessonTitle, &h.BlockIDs,
			&h.Status, &sub, &rev, &h.CreatedAt, &h.TimerSeconds, &tst); err != nil {
			return nil, err
		}
		if sub.Valid {
			t := sub.Time
			h.SubmittedAt = &t
		}
		if rev.Valid {
			t := rev.Time
			h.ReviewedAt = &t
		}
		if tst.Valid {
			t := tst.Time
			h.TimerStartedAt = &t
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// AssignClassHomework добавляет упражнения всем ученикам класса. Если строка
// ученика за этот урок уже есть — блоки объединяются, статус снова assigned.
func (db *DB) AssignClassHomework(ctx context.Context, classID, lessonID int64, blockIDs []int64, studentIDs []int64) ([]ClassHomework, error) {
	if len(blockIDs) == 0 {
		return nil, errors.New("не выбраны упражнения")
	}
	if len(studentIDs) == 0 {
		rows, err := db.QueryContext(ctx, `select student_id from class_student where class_id = $1`, classID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				return nil, err
			}
			studentIDs = append(studentIDs, id)
		}
	}
	if len(studentIDs) == 0 {
		return nil, errors.New("в классе нет учеников")
	}
	raw, _ := json.Marshal(blockIDs)
	_, _ = db.ExecContext(ctx, `insert into class_lesson (class_id, lesson_id) values ($1, $2) on conflict do nothing`, classID, lessonID)
	err := withTx(ctx, db, func(tx *sql.Tx) error {
		for _, sid := range studentIDs {
			var old []byte
			err := tx.QueryRowContext(ctx, `
				select block_ids from class_homework where class_id = $1 and student_id = $2 and lesson_id = $3`,
				classID, sid, lessonID).Scan(&old)
			if err == nil {
				var ids []int64
				_ = json.Unmarshal(old, &ids)
				seen := map[int64]bool{}
				for _, id := range ids {
					seen[id] = true
				}
				for _, id := range blockIDs {
					if !seen[id] {
						ids = append(ids, id)
					}
				}
				raw, _ = json.Marshal(ids)
				if _, err := tx.ExecContext(ctx, `
					update class_homework set block_ids = $4, status = 'assigned', submitted_at = null, reviewed_at = null
					where class_id = $1 and student_id = $2 and lesson_id = $3`,
					classID, sid, lessonID, raw); err != nil {
					return err
				}
				continue
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			if _, err := tx.ExecContext(ctx, `
				insert into class_homework (class_id, student_id, lesson_id, block_ids, sort_order)
				values ($1,$2,$3,$4, coalesce((select max(sort_order) from class_homework where class_id = $1), 0) + 1)`, classID, sid, lessonID, raw); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return db.ListClassHomework(ctx, classID)
}

func (db *DB) SetClassHomework(ctx context.Context, classID, studentID, lessonID int64, blockIDs []int64) error {
	if len(blockIDs) == 0 {
		_, err := db.ExecContext(ctx, `delete from class_homework where class_id = $1 and student_id = $2 and lesson_id = $3`, classID, studentID, lessonID)
		return err
	}
	raw, _ := json.Marshal(blockIDs)
	_, err := db.ExecContext(ctx, `
		insert into class_homework (class_id, student_id, lesson_id, block_ids, status, sort_order)
		values ($1, $2, $3, $4, 'assigned', coalesce((select max(sort_order) from class_homework where class_id = $1), 0) + 1)
		on conflict (class_id, student_id, lesson_id) do update
		set block_ids = excluded.block_ids, status = 'assigned', submitted_at = null, reviewed_at = null`,
		classID, studentID, lessonID, raw)
	if err == nil {
		// выданная домашка делает урок прикреплённым к классу
		_, _ = db.ExecContext(ctx, `insert into class_lesson (class_id, lesson_id) values ($1, $2) on conflict do nothing`, classID, lessonID)
	}
	return err
}

// SetClassHomeworkTimer — учитель включает (или отменяет, seconds=0) таймер на ДЗ.
// Смена длительности сбрасывает старт: ученик начнёт заново.
func (db *DB) SetClassHomeworkTimer(ctx context.Context, classID, homeworkID int64, seconds int) error {
	var started any
	if seconds <= 0 {
		started = nil
	} else {
		started = nil
	}
	_, err := db.ExecContext(ctx, `
		update class_homework set timer_seconds = $3, timer_started_at = $4
		where id = $1 and class_id = $2`, homeworkID, classID, seconds, started)
	return err
}

// StartClassHomeworkTimer — ученик нажал «Начать»: старт пишется на сервере.
func (db *DB) StartClassHomeworkTimer(ctx context.Context, classID, studentID, homeworkID int64) (*time.Time, error) {
	var started time.Time
	err := db.QueryRowContext(ctx, `
		update class_homework set timer_started_at = coalesce(timer_started_at, now())
		where id = $3 and class_id = $1 and student_id = $2 and timer_seconds > 0
		returning timer_started_at`, classID, studentID, homeworkID).Scan(&started)
	if err != nil {
		return nil, err
	}
	return &started, nil
}

// ListBlockTimers — старты таймеров по упражнениям для ученика класса.
func (db *DB) ListBlockTimers(ctx context.Context, classID, studentID int64) (map[int64]time.Time, error) {
	rows, err := db.QueryContext(ctx, `
		select block_id, started_at from block_timer
		where class_id = $1 and student_id = $2`, classID, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[int64]time.Time{}
	for rows.Next() {
		var id int64
		var t time.Time
		if err := rows.Scan(&id, &t); err != nil {
			return nil, err
		}
		out[id] = t
	}
	return out, rows.Err()
}

// StartBlockTimer — старт таймера упражнения у ученика (идемпотентно).
func (db *DB) StartBlockTimer(ctx context.Context, classID, studentID, blockID int64) (*time.Time, error) {
	var started time.Time
	err := db.QueryRowContext(ctx, `
		insert into block_timer (class_id, student_id, block_id, started_at)
		values ($1, $2, $3, now())
		on conflict (class_id, student_id, block_id) do update set started_at = block_timer.started_at
		returning started_at`, classID, studentID, blockID).Scan(&started)
	if err != nil {
		return nil, err
	}
	return &started, nil
}

// ReorderClassHomework — ручной порядок карточек ДЗ: переданный список идёт сверху.
func (db *DB) ReorderClassHomework(ctx context.Context, classID int64, ids []int64) error {
	if len(ids) == 0 {
		return nil
	}
	var max int64
	if err := db.QueryRowContext(ctx, `select coalesce(max(sort_order), 0) from class_homework where class_id = $1`, classID).Scan(&max); err != nil {
		return err
	}
	for i, id := range ids {
		if _, err := db.ExecContext(ctx, `update class_homework set sort_order = $3 where id = $1 and class_id = $2`,
			id, classID, max+int64(len(ids)-i)); err != nil {
			return err
		}
	}
	return nil
}

func (db *DB) SubmitClassHomework(ctx context.Context, classID, studentID, homeworkID int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `
		update class_homework set status = 'submitted', submitted_at = now()
		where id = $3 and class_id = $1 and student_id = $2 and status in ('assigned','revision')`,
		classID, studentID, homeworkID)
	if err != nil {
		return false, err
	}
	n, _ := tag.RowsAffected()
	return n > 0, nil
}

func (db *DB) ReviewClassHomework(ctx context.Context, classID, homeworkID int64, status string) (bool, error) {
	// проверка сданной работы: submitted → done/revision;
	// «Изменить статус» завершённой: done → assigned/revision
	if status != "revision" && status != "done" && status != "assigned" {
		return false, errors.New("неверный статус")
	}
	tag, err := db.ExecContext(ctx, `
		update class_homework set status = $3, reviewed_at = now()
		where id = $1 and class_id = $2
		  and (status = 'submitted' or (status = 'done' and $3 in ('assigned','revision')))`,
		homeworkID, classID, status)
	if err != nil {
		return false, err
	}
	n, _ := tag.RowsAffected()
	return n > 0, nil
}

func (db *DB) PendingHomeworkCount(ctx context.Context, studentID int64) (int, error) {
	var n int
	err := db.QueryRowContext(ctx, `
		select count(*) from class_homework where student_id = $1 and status in ('assigned','revision')`,
		studentID).Scan(&n)
	return n, err
}

type ClassChatMessage struct {
	ID        int64     `json:"id"`
	Role      string    `json:"role"`
	StudentID *int64    `json:"studentId"`
	Author    string    `json:"author"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"createdAt"`
}

func (db *DB) ListClassChat(ctx context.Context, classID int64) ([]ClassChatMessage, error) {
	rows, err := db.QueryContext(ctx, `
		select id, role, student_id, author, body, created_at
		from class_chat where class_id = $1 order by id limit 200`, classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ClassChatMessage{}
	for rows.Next() {
		var m ClassChatMessage
		var sid sql.NullInt64
		if err := rows.Scan(&m.ID, &m.Role, &sid, &m.Author, &m.Body, &m.CreatedAt); err != nil {
			return nil, err
		}
		if sid.Valid {
			v := sid.Int64
			m.StudentID = &v
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (db *DB) AddClassChat(ctx context.Context, classID int64, role string, studentID *int64, author, body string) (*ClassChatMessage, error) {
	var m ClassChatMessage
	var sid sql.NullInt64
	if studentID != nil {
		sid = sql.NullInt64{Int64: *studentID, Valid: true}
	}
	err := db.QueryRowContext(ctx, `
		insert into class_chat (class_id, role, student_id, author, body)
		values ($1,$2,$3,$4,$5)
		returning id, role, student_id, author, body, created_at`,
		classID, role, sid, author, body).
		Scan(&m.ID, &m.Role, &sid, &m.Author, &m.Body, &m.CreatedAt)
	if sid.Valid {
		v := sid.Int64
		m.StudentID = &v
	}
	return &m, err
}

type ClassStudentStat struct {
	StudentID   int64  `json:"studentId"`
	Name        string `json:"name"`
	Submissions int    `json:"submissions"`
	OK          int    `json:"ok"`
	Pending     int    `json:"pending"`
	Homework    string `json:"homework"`
}

type ClassStats struct {
	Students     int                `json:"students"`
	Submissions  int                `json:"submissions"`
	OK           int                `json:"ok"`
	Pending      int                `json:"pending"`
	HomeworkWait int                `json:"homeworkWait"`
	HomeworkDone int                `json:"homeworkDone"`
	PerStudent   []ClassStudentStat `json:"perStudent"`
}

func (db *DB) ClassStats(ctx context.Context, classID int64) (*ClassStats, error) {
	c, err := db.ClassByID(ctx, classID)
	if err != nil || c == nil {
		return nil, err
	}
	out := &ClassStats{PerStudent: []ClassStudentStat{}}
	rows, err := db.QueryContext(ctx, `
		select s.id, s.name,
		  (select count(*) from submission sub where sub.student_id = s.id and sub.lesson_id = $2),
		  (select count(*) from submission sub where sub.student_id = s.id and sub.lesson_id = $2 and sub.status in ('auto_ok','graded')),
		  (select count(*) from submission sub where sub.student_id = s.id and sub.lesson_id = $2 and sub.status = 'pending'),
		  coalesce((select h.status from class_homework h where h.class_id = $1 and h.student_id = s.id order by h.id desc limit 1), '')
		from class_student cs join student s on s.id = cs.student_id
		where cs.class_id = $1 order by lower(s.name), s.id`, classID, nullableInt64(c.PinnedLessonID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var st ClassStudentStat
		if err := rows.Scan(&st.StudentID, &st.Name, &st.Submissions, &st.OK, &st.Pending, &st.Homework); err != nil {
			return nil, err
		}
		out.Students++
		out.Submissions += st.Submissions
		out.OK += st.OK
		out.Pending += st.Pending
		if st.Homework == "submitted" {
			out.HomeworkWait++
		}
		if st.Homework == "done" {
			out.HomeworkDone++
		}
		out.PerStudent = append(out.PerStudent, st)
	}
	return out, rows.Err()
}

func nullableInt64(v *int64) any {
	if v == nil {
		return nil
	}
	return *v
}

// TouchStudentPresence — ученик в кабинете: онлайн, но не в комнате.
func (db *DB) TouchStudentPresence(ctx context.Context, studentID int64) error {
	_, err := db.ExecContext(ctx, `
		insert into class_presence (class_id, student_id, last_seen, in_room)
		select class_id, student_id, now(), false from class_student where student_id = $1
		on conflict (class_id, student_id)
		do update set last_seen = now()`, studentID)
	return err
}

// OfflineStudent — вышел из школы: для учителя серый.
func (db *DB) OfflineStudent(ctx context.Context, studentID int64) error {
	_, err := db.ExecContext(ctx, `
		update class_presence set in_room = false, last_seen = now() - interval '10 minutes'
		where student_id = $1`, studentID)
	return err
}

// ClassesForLesson — классы, к которым прикреплён урок (для live-обновлений).
func (db *DB) ClassesForLesson(ctx context.Context, lessonID int64) ([]int64, error) {
	// закреплённый урок ИЛИ урок, выданный как домашняя работа: правки и сброс
	// ответов должны долетать и до страницы домашки, даже если урок не закреплён
	rows, err := db.QueryContext(ctx, `
		select id from class where pinned_lesson_id = $1
		union
		select distinct class_id from class_homework where lesson_id = $1
		order by id`, lessonID)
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

// ClassRoomWithLesson — та же комната, но с указанным уроком вместо закреплённого
// (для режима предпросмотра у учителя: класс и ученики не меняются).
func (db *DB) ClassRoomWithLesson(ctx context.Context, classID, lessonID int64, asTeacher bool, studentID int64) (*ClassRoom, error) {
	c, err := db.ClassByID(ctx, classID)
	if err != nil || c == nil {
		return nil, err
	}
	lesson, blocks, err := db.StudentLessonRaw(ctx, lessonID)
	if err != nil {
		return nil, err
	}
	room := &ClassRoom{
		Class:       *c,
		Lesson:      lesson,
		Blocks:      blocks,
		Students:    []ClassStudent{},
		Submissions: []Submission{},
		Comments:    []ClassComment{},
	}
	if c.TeacherID > 0 {
		var t ClassTeacher
		if err := db.QueryRowContext(ctx, `select id, coalesce(nullif(brand_name,''), nullif(name,''), email), coalesce(brand_name,''), email from teacher where id = $1`, c.TeacherID).Scan(&t.ID, &t.Name, &t.BrandName, &t.Email); err == nil {
			room.Teacher = &t
		}
	}
	if lesson != nil {
		if u, _ := db.LessonZoomURL(ctx, lesson.ID); u != "" {
			room.ZoomURL = u
		}
	}
	students, err := db.ClassStudents(ctx, classID)
	if err != nil {
		return nil, err
	}
	room.Students = students
	if room.Students == nil {
		room.Students = []ClassStudent{}
	}
	// ответы по этому уроку (для подсветки у учителя)
	args := []any{lessonID}
	where := "s.lesson_id = $1"
	if !asTeacher {
		where += " and s.student_id = $2"
		args = append(args, studentID)
	} else {
		where += " and s.student_id in (select student_id from class_student where class_id = $2)"
		args = append(args, classID)
	}
	rows, err := db.QueryContext(ctx, `
		select s.id, s.student_id, s.lesson_id, s.block_id, s.attempt, s.is_teacher, s.answer, s.field_results,
		       s.media_path, s.status, s.score, s.teacher_comment, s.created_at, s.checked_at, s.focus_field
		from submission s where `+where+` order by s.student_id, s.block_id, s.created_at, s.id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		sub, err := scanClassSubmission(rows)
		if err != nil {
			return nil, err
		}
		room.Submissions = append(room.Submissions, *sub)
	}
	if !asTeacher {
		for i := range room.Blocks {
			room.Blocks[i].Answer = nil // ответы ученику не отдаются
		}
	}
	return room, rows.Err()
}

// ClassLessonIDs — уроки, которые учитель хотя бы раз прикреплял к классу.
func (db *DB) ClassLessonIDs(ctx context.Context, classID int64) ([]int64, error) {
	rows, err := db.QueryContext(ctx, `select lesson_id from class_lesson where class_id = $1 order by added_at`, classID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []int64{}
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// LessonInClass — прикреплял ли учитель этот урок к классу.
func (db *DB) LessonInClass(ctx context.Context, classID, lessonID int64) (bool, error) {
	var ok bool
	err := db.QueryRowContext(ctx, `select exists(select 1 from class_lesson where class_id = $1 and lesson_id = $2)`, classID, lessonID).Scan(&ok)
	return ok, err
}

type PendingHomework struct {
	ID          int64      `json:"id"`
	ClassID     int64      `json:"classId"`
	ClassName   string     `json:"className"`
	StudentID   int64      `json:"studentId"`
	StudentName string     `json:"studentName"`
	LessonID    int64      `json:"lessonId"`
	LessonTitle string     `json:"lessonTitle"`
	SubmittedAt *time.Time `json:"submittedAt"`
}

func (db *DB) ListPendingClassHomework(ctx context.Context, teacherID int64) ([]PendingHomework, error) {
	rows, err := db.QueryContext(ctx, `
		select h.id, h.class_id, c.name, h.student_id, s.name, h.lesson_id, l.title, h.submitted_at
		from class_homework h
		join class c on c.id = h.class_id
		join student s on s.id = h.student_id
		join lesson l on l.id = h.lesson_id
		where c.teacher_id = $1 and h.status = 'submitted'
		order by h.submitted_at desc nulls last, h.id desc`, teacherID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PendingHomework{}
	for rows.Next() {
		var h PendingHomework
		var sub sql.NullTime
		if err := rows.Scan(&h.ID, &h.ClassID, &h.ClassName, &h.StudentID, &h.StudentName, &h.LessonID, &h.LessonTitle, &sub); err != nil {
			return nil, err
		}
		if sub.Valid {
			t := sub.Time
			h.SubmittedAt = &t
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// DeleteClassHomework — полностью удалить домашнюю работу ученика.
func (db *DB) DeleteClassHomework(ctx context.Context, classID, homeworkID int64) (int64, error) {
	var studentID int64
	err := db.QueryRowContext(ctx, `select student_id from class_homework where id = $1 and class_id = $2`, homeworkID, classID).Scan(&studentID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	_, err = db.ExecContext(ctx, `delete from class_homework where id = $1 and class_id = $2`, homeworkID, classID)
	return studentID, err
}

// SaveHomeworkDraft — сохранить общий черновик поля (эссе), чтобы он выживал F5 у обеих ролей.
func (db *DB) SaveHomeworkDraft(ctx context.Context, classID, studentID, blockID int64, answer json.RawMessage, by string) error {
	if len(answer) == 0 || len(answer) > 200000 {
		return nil
	}
	// пустой текст не должен затирать уже набранный черновик
	var asString string
	if json.Unmarshal(answer, &asString) == nil {
		plain := strings.TrimSpace(stripHTMLTags(asString))
		if plain == "" {
			return nil
		}
	} else {
		var obj struct {
			Text string `json:"text"`
		}
		if json.Unmarshal(answer, &obj) == nil && strings.TrimSpace(obj.Text) == "" {
			return nil
		}
	}
	_, err := db.ExecContext(ctx, `
		insert into homework_draft (class_id, student_id, block_id, answer, updated_by)
		values ($1, $2, $3, $4, $5)
		on conflict (class_id, student_id, block_id) do update
		set answer = excluded.answer, updated_by = excluded.updated_by, updated_at = now()`,
		classID, studentID, blockID, answer, by)
	return err
}

type HomeworkDraft struct {
	BlockID   int64           `json:"blockId"`
	Answer    json.RawMessage `json:"answer"`
	UpdatedBy string          `json:"updatedBy"`
}

func (db *DB) ListHomeworkDrafts(ctx context.Context, classID, studentID int64) ([]HomeworkDraft, error) {
	rows, err := db.QueryContext(ctx, `select block_id, answer, updated_by from homework_draft where class_id = $1 and student_id = $2`, classID, studentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []HomeworkDraft{}
	for rows.Next() {
		var d HomeworkDraft
		if err := rows.Scan(&d.BlockID, &d.Answer, &d.UpdatedBy); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// HomeworkHasBlock — блок входит в выданную этому ученику домашнюю работу.
func (db *DB) HomeworkHasBlock(ctx context.Context, studentID, blockID int64) (bool, error) {
	var ok bool
	err := db.QueryRowContext(ctx, `
		select exists(
			select 1 from class_homework h
			join class_student cs on cs.class_id = h.class_id and cs.student_id = h.student_id
			where h.student_id = $1 and h.block_ids @> to_jsonb($2::bigint)
		)`, studentID, blockID).Scan(&ok)
	return ok, err
}

func stripHTMLTags(s string) string {
	var b strings.Builder
	inTag := false
	for _, r := range s {
		switch r {
		case '<':
			inTag = true
		case '>':
			inTag = false
		default:
			if !inTag {
				b.WriteRune(r)
			}
		}
	}
	return b.String()
}
