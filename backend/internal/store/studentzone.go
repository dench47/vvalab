// Зона ученика: что видно по токену, доступ, приём ответов.
package store

import (
	"context"
	"strconv"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

const taskTypes = `('test','true_false','cloze','word_bank','sentence','text_order','match_words','columns','unscramble','drag_word_image','enter_word_image','select_word_image','essay','voice')`

// StudentLessonInfo — урок с прогрессом для зоны ученика.
type StudentLessonInfo struct {
	Lesson
	Done      int `json:"done"`      // заданий с отправленным ответом
	TotalTask int `json:"totalTask"` // всего заданий в уроке
}

type StudentModuleInfo struct {
	Module
	Lessons []StudentLessonInfo `json:"lessons"`
}

type StudentCourseInfo struct {
	Course
	Modules []StudentModuleInfo `json:"modules"`
}

type StudentOverview struct {
	Name        string              `json:"name"`
	AvatarURL   string              `json:"avatarUrl"`
	Email       string              `json:"email"`
	Phone       string              `json:"phone"`
	Courses     []StudentCourseInfo `json:"courses"`
	SoloLessons []StudentLessonInfo `json:"soloLessons"` // точечные уроки вне выданных курсов
}

func (db *DB) StudentOverview(ctx context.Context, studentID int64) (*StudentOverview, error) {
	ov := &StudentOverview{Courses: []StudentCourseInfo{}, SoloLessons: []StudentLessonInfo{}}

	// выданные курсы
	rows, err := db.QueryContext(ctx, `
		select c.id, c.title, c.description, c.position, c.archived, c.cover_url
		from course c join course_access ca on ca.course_id = c.id
		where ca.student_id = $1 and not c.archived
		order by c.position, c.id`, studentID)
	if err != nil {
		return nil, err
	}
	var courseIDs []int64
	for rows.Next() {
		c, err := scanCourse(rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		ov.Courses = append(ov.Courses, StudentCourseInfo{Course: *c, Modules: []StudentModuleInfo{}})
		courseIDs = append(courseIDs, c.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()

	if len(courseIDs) > 0 {
		// модули выданных курсов
		modRows, err := db.QueryContext(ctx, `
			select m.id, m.course_id, m.title, m.position, coalesce(m.parent_id, 0)
			from module m where m.course_id = any($1)
			order by m.position, m.id`, courseIDs)
		if err != nil {
			return nil, err
		}
		byCourse := map[int64][]StudentModuleInfo{}
		var moduleIDs []int64
		for modRows.Next() {
			var m Module
			if err := modRows.Scan(&m.ID, &m.CourseID, &m.Title, &m.Position, &m.ParentID); err != nil {
				modRows.Close()
				return nil, err
			}
			byCourse[m.CourseID] = append(byCourse[m.CourseID],
				StudentModuleInfo{Module: m, Lessons: []StudentLessonInfo{}})
			moduleIDs = append(moduleIDs, m.ID)
		}
		if err := modRows.Err(); err != nil {
			return nil, err
		}
		modRows.Close()
		for i := range ov.Courses {
			ov.Courses[i].Modules = byCourse[ov.Courses[i].ID]
		}

		if len(moduleIDs) > 0 {
			// опубликованные уроки + счётчики
			err = db.fillLessonInfos(ctx, studentID, moduleIDs, func(courseID int64, info StudentLessonInfo) {
				for ci := range ov.Courses {
					if ov.Courses[ci].ID != courseID {
						continue
					}
					for mi := range ov.Courses[ci].Modules {
						if ov.Courses[ci].Modules[mi].ID == info.ModuleID {
							ov.Courses[ci].Modules[mi].Lessons = append(
								ov.Courses[ci].Modules[mi].Lessons, info)
						}
					}
				}
			})
			if err != nil {
				return nil, err
			}
		}
	}

	// точечные уроки вне выданных курсов
	soloRows, err := db.QueryContext(ctx, `
		select l.id, l.module_id, l.title, l.position, l.published, l.time_limit_sec, m.course_id
		from assignment a
		join lesson l on l.id = a.lesson_id
		join module m on m.id = l.module_id
		where a.student_id = $1 and l.published
		  and m.course_id not in (select course_id from course_access where student_id = $1)
		order by m.position, l.position`, studentID)
	if err != nil {
		return nil, err
	}
	defer soloRows.Close()
	var soloIDs []int64
	soloCourse := map[int64]int64{}
	for soloRows.Next() {
		var l Lesson
		var courseID int64
		if err := soloRows.Scan(&l.ID, &l.ModuleID, &l.Title, &l.Position, &l.Published, &l.TimeLimitSec, &courseID); err != nil {
			return nil, err
		}
		soloIDs = append(soloIDs, l.ID)
		soloCourse[l.ID] = courseID
		ov.SoloLessons = append(ov.SoloLessons, StudentLessonInfo{Lesson: l})
	}
	if err := soloRows.Err(); err != nil {
		return nil, err
	}
	if len(soloIDs) > 0 {
		done, total, err := db.taskCounts(ctx, studentID, soloIDs)
		if err != nil {
			return nil, err
		}
		for i := range ov.SoloLessons {
			ov.SoloLessons[i].Done = done[ov.SoloLessons[i].ID]
			ov.SoloLessons[i].TotalTask = total[ov.SoloLessons[i].ID]
		}
	}
	_ = soloCourse
	return ov, nil
}

// fillLessonInfos — опубликованные уроки модулей с прогрессом; каждому уроку зовеём add.
func (db *DB) fillLessonInfos(ctx context.Context, studentID int64, moduleIDs []int64,
	add func(courseID int64, info StudentLessonInfo),
) error {
	rows, err := db.QueryContext(ctx, `
		select l.id, l.module_id, l.title, l.position, l.published, l.time_limit_sec, m.course_id
		from lesson l join module m on m.id = l.module_id
		where l.module_id = any($1) and l.published
		order by l.position, l.id`, moduleIDs)
	if err != nil {
		return err
	}
	var ids []int64
	type ref struct {
		courseID int64
		info     StudentLessonInfo
	}
	refs := map[int64]ref{}
	for rows.Next() {
		var l Lesson
		var courseID int64
		if err := rows.Scan(&l.ID, &l.ModuleID, &l.Title, &l.Position, &l.Published, &l.TimeLimitSec, &courseID); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, l.ID)
		refs[l.ID] = ref{courseID: courseID, info: StudentLessonInfo{Lesson: l}}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	done, total, err := db.taskCounts(ctx, studentID, ids)
	if err != nil {
		return err
	}
	for _, id := range ids { // порядок из запроса сохранён в ids
		r := refs[id]
		r.info.Done = done[id]
		r.info.TotalTask = total[id]
		add(r.courseID, r.info)
	}
	return nil
}

func (db *DB) taskCounts(ctx context.Context, studentID int64, lessonIDs []int64) (done, total map[int64]int, err error) {
	done, total = map[int64]int{}, map[int64]int{}
	rows, err := db.QueryContext(ctx, `
		select lesson_id, count(*) from block
		where lesson_id = any($1) and type in `+taskTypes+`
		  and not (type = 'essay' and (payload->>'answerOnly')::boolean is true)
		group by lesson_id`, lessonIDs)
	if err != nil {
		return nil, nil, err
	}
	for rows.Next() {
		var id int64
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			rows.Close()
			return nil, nil, err
		}
		total[id] = n
	}
	rows.Close()
	if err != nil {
		return nil, nil, err
	}

	rows, err = db.QueryContext(ctx, `
		select lesson_id, count(distinct block_id) from submission
		where student_id = $1 and lesson_id = any($2)
		group by lesson_id`, studentID, lessonIDs)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var n int
		if err := rows.Scan(&id, &n); err != nil {
			return nil, nil, err
		}
		done[id] = n
	}
	return done, total, rows.Err()
}

// CanOpenLesson — урок опубликован и (курс выдан ИЛИ урок назначен точечно).
func (db *DB) CanOpenLesson(ctx context.Context, studentID, lessonID int64) (bool, error) {
	var ok bool
	err := db.QueryRowContext(ctx, `
		select
		  exists(
		    select 1 from lesson l
		    join module m on m.id = l.module_id
		    join course_access ca on ca.course_id = m.course_id
		    where l.id = $2 and l.published and ca.student_id = $1)
		  or exists(
		    select 1 from assignment a join lesson l on l.id = a.lesson_id
		    where a.student_id = $1 and a.lesson_id = $2 and l.published)
		  or exists(
		    -- закреплённый за классом урок доступен ученику и без публикации:
		    -- учитель осознанно вывел его в комнату (публикация — про каталог курсов)
		    select 1 from class c join class_student cs on cs.class_id = c.id
		    join lesson l on l.id = c.pinned_lesson_id
		    where cs.student_id = $1 and c.pinned_lesson_id = $2)`,
		studentID, lessonID).Scan(&ok)
	return ok, err
}

// TouchLessonStart — первое открытие урока учеником фиксирует точку отсчёта
// таймера; повторные вызовы возвращают уже записанное время.
func (db *DB) TouchLessonStart(ctx context.Context, studentID, lessonID int64) (time.Time, error) {
	var startedAt time.Time
	err := db.QueryRowContext(ctx, `
		with ins as (
			insert into lesson_start (student_id, lesson_id) values ($1, $2)
			on conflict do nothing
			returning started_at
		)
		select started_at from ins
		union all
		select started_at from lesson_start where student_id = $1 and lesson_id = $2
		limit 1`, studentID, lessonID).Scan(&startedAt)
	return startedAt, err
}

// LessonTimeExpired — вышел ли лимит времени урока (+60с запаса на отправку).
// Нет лимита или урок не открывали — false.
func (db *DB) LessonTimeExpired(ctx context.Context, studentID, lessonID int64) (bool, error) {
	var expired bool
	err := db.QueryRowContext(ctx, `
		select l.time_limit_sec > 0
		       and ls.started_at + make_interval(secs => l.time_limit_sec + 60) < now()
		from lesson l
		join lesson_start ls on ls.lesson_id = l.id and ls.student_id = $1
		where l.id = $2`, studentID, lessonID).Scan(&expired)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return expired, err
}

// StudentLesson — блоки (без answer) + сабмиссии ученика по уроку.
func (db *DB) StudentLesson(ctx context.Context, studentID, lessonID int64) (*Lesson, []Block, []Submission, error) {
	l, err := db.GetLesson(ctx, lessonID)
	if err != nil {
		return nil, nil, nil, err
	}
	if l == nil {
		return nil, nil, nil, nil
	}
	blocks, err := db.ListBlocks(ctx, lessonID)
	if err != nil {
		return nil, nil, nil, err
	}
	for i := range blocks {
		blocks[i].Answer = nil // ответы ученику не отдаются
	}
	subs, err := db.QueryContextStudentSubmissions(ctx, studentID, lessonID)
	if err != nil {
		return nil, nil, nil, err
	}
	return &l.Lesson, blocks, subs, nil
}

func (db *DB) QueryContextStudentSubmissions(ctx context.Context, studentID, lessonID int64) ([]Submission, error) {
	rows, err := db.QueryContext(ctx, `
		select id, student_id, lesson_id, block_id, attempt, answer, field_results, media_path,
		       status, score, teacher_comment, created_at, checked_at, focus_field
		from submission where student_id = $1 and lesson_id = $2
		order by block_id, attempt, id`, studentID, lessonID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Submission
	for rows.Next() {
		var s Submission
		var media, comment sql.NullString
		var fieldResults []byte
		var score sql.NullInt64
		var checked sql.NullTime
		var focus sql.NullInt64
		if err := rows.Scan(&s.ID, &s.StudentID, &s.LessonID, &s.BlockID, &s.Attempt, &s.Answer, &fieldResults,
			&media, &s.Status, &score, &comment, &s.CreatedAt, &checked, &focus); err != nil {
			return nil, err
		}
		s.FieldResults = fieldResults
		s.MediaPath = media.String
		if focus.Valid {
			v := int(focus.Int64)
			s.FocusField = &v
		}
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
		out = append(out, s)
	}
	return out, rows.Err()
}

// ExportData — всё, что попадает в ZIP-архив (см. server/export.go).
type ExportData struct {
	Courses     []CourseTree
	Students    []Student
	Submissions []Submission
	FilePaths   []string
}

// ExportAll — всё содержимое для ZIP-архива.
func (db *DB) ExportAll(ctx context.Context) (ExportData, error) {
	var data ExportData

	courses, err := db.ListCourses(ctx)
	if err != nil {
		return data, err
	}
	data.Courses = []CourseTree{}
	for _, c := range courses {
		tree, err := db.GetCourseTree(ctx, c.ID)
		if err != nil {
			return data, err
		}
		if tree != nil {
			data.Courses = append(data.Courses, *tree)
		}
	}

	if data.Students, err = db.ListStudents(ctx); err != nil {
		return data, err
	}
	if data.Students == nil {
		data.Students = []Student{}
	}

	rows, err := db.QueryContext(ctx, `
		select id, student_id, lesson_id, block_id, attempt, answer, media_path,
		       status, score, teacher_comment, created_at, checked_at
		from submission order by id`)
	if err != nil {
		return data, err
	}
	defer rows.Close()
	data.Submissions = []Submission{}
	for rows.Next() {
		s, err := scanSubmission(rows)
		if err != nil {
			return data, err
		}
		data.Submissions = append(data.Submissions, *s)
	}
	if err := rows.Err(); err != nil {
		return data, err
	}

	// файлы: медиа уроков + голоса
	fileRows, err := db.QueryContext(ctx, `
		select path from media
		union all
		select media_path from submission where media_path is not null`)
	if err != nil {
		return data, err
	}
	defer fileRows.Close()
	for fileRows.Next() {
		var p string
		if err := fileRows.Scan(&p); err != nil {
			return data, err
		}
		data.FilePaths = append(data.FilePaths, p)
	}
	return data, fileRows.Err()
}

// scanSubmission — общий скан строки submission (NULL-поля → указатели).
func scanSubmission(row interface{ Scan(...any) error }) (*Submission, error) {
	var s Submission
	var media, comment sql.NullString
	var score sql.NullInt64
	var checked sql.NullTime
	var focus sql.NullInt64
	if err := row.Scan(&s.ID, &s.StudentID, &s.LessonID, &s.BlockID, &s.Attempt, &s.Answer,
		&media, &s.Status, &score, &comment, &s.CreatedAt, &checked, &focus); err != nil {
		return nil, err
	}
	if focus.Valid {
		v := int(focus.Int64)
		s.FocusField = &v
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
	if checked.Valid {
		v := checked.Time
		s.CheckedAt = &v
	}
	return &s, nil
}

// UpdateSubmissionAnswer — правка ответа уже сохранённой отправки: нужна для
// автоподстановки верного слова после исчерпания попыток.
func (db *DB) UpdateSubmissionAnswer(ctx context.Context, id int64, answer []byte) error {
	_, err := db.ExecContext(ctx, `update submission set answer = $1 where id = $2`, answer, id)
	return err
}

// InsertSubmission — очередная попытка: номер = max(attempt)+1 по (ученик, блок).
// Лимит попыток — на пропуск, а не на блок: для
// ответов-массивов попытки считаются по каждому индексу из истории отправок;
// верный пропуск и пропуск, исчерпавший лимит ошибок, заморожены — повтор их
// последнего значения попытку не тратит, а новое значение сверх лимита
// отклоняется. Для не-массивных ответов остаётся лимит на блок.
// maxAttempts = 0 — без ограничений; при исчерпании лимита возвращает nil, nil, nil.
// includeTeacher — считать ли демо-ответы учителя (is_teacher) попытками ученика
// (по умолчанию выключен).
// Третья величина — fieldAttempts: счётчик отправок по каждому индексу поля
// (для точек-индикаторов в рассылке класса).
func (db *DB) InsertSubmission(ctx context.Context, studentID, lessonID, blockID int64,
	answer []byte, fieldResults []byte, mediaPath string, status string, maxAttempts int, includeTeacher bool, focus int, blockType string,
) (*Submission, []int, error) {
	// Нумерация попыток и лимит — общие для всех ролей: ответ учителя (is_teacher)
	// занимает ту же попытку, что и ответ ученика, иначе номера совпадают и
	// клиентские списки сабмиссий расходятся (точки/значения у ролей разные).
	rows, err := db.QueryContext(ctx, `
		select answer, field_results, focus_field from submission
		where student_id = $1 and block_id = $2
		order by attempt, id`, studentID, blockID)
	if err != nil {
		return nil, nil, err
	}
	var priorAnswers [][]byte
	var priorFocus []int // индекс поля, выбранного вручную (фокус), -1 = нет
	var lastFields []bool  // последний непустой field_results
	for rows.Next() {
		var a []byte
		var f sql.NullString
		var fo sql.NullInt64
		if err := rows.Scan(&a, &f, &fo); err != nil {
			rows.Close()
			return nil, nil, err
		}
		priorAnswers = append(priorAnswers, a)
		if fo.Valid {
			priorFocus = append(priorFocus, int(fo.Int64))
		} else {
			priorFocus = append(priorFocus, -1)
		}
		if f.Valid && strings.TrimSpace(f.String) != "" && f.String != "null" {
			var fields []bool
			if json.Unmarshal([]byte(f.String), &fields) == nil {
				lastFields = fields
			}
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, nil, err
	}
	rows.Close()
	n := len(priorAnswers) + 1

	var newArr []json.RawMessage
	isArray := json.Unmarshal(answer, &newArr) == nil
	fieldAttempts := make([]int, 0)
	// 1.1: ответ — «слово → картинка», поле здесь картинка: попытку тратит
	// отправка, в которой набор слов на картинке изменился (или она в фокусе).
	imageMode := blockType == "drag_word_image"
	sigOf := func(arr []json.RawMessage, ii int) string {
		parts := make([]string, 0, len(arr))
		for wi, v := range arr {
			n := -1
			_ = json.Unmarshal(v, &n)
			if n == ii {
				parts = append(parts, strconv.Itoa(wi))
			}
		}
		return strings.Join(parts, ",")
	}
	if isArray && imageMode {
		// сколько картинок всего — по последнему ответу (максимальный индекс)
		maxImg := -1
		for _, v := range newArr {
			n := -1
			_ = json.Unmarshal(v, &n)
			if n > maxImg {
				maxImg = n
			}
		}
		used := make([]int, maxImg+1)
		prev := make([]string, maxImg+1)
		for k, pa := range priorAnswers {
			var arr []json.RawMessage
			if json.Unmarshal(pa, &arr) != nil {
				continue
			}
			touched := make([]bool, maxImg+1)
			for ii := 0; ii <= maxImg; ii++ {
				s := sigOf(arr, ii)
				if s != prev[ii] {
					used[ii]++
					prev[ii] = s
					touched[ii] = true
				}
			}
			if k < len(priorFocus) {
				f := priorFocus[k]
				if f >= 0 && f <= maxImg && !touched[f] {
					used[f]++
				}
			}
		}
		cur := make([]bool, maxImg+1)
		for ii := 0; ii <= maxImg; ii++ {
			if ii == focus || sigOf(newArr, ii) != prev[ii] {
				cur[ii] = true
			}
		}
		for ii := 0; ii <= maxImg; ii++ {
			if !cur[ii] {
				continue
			}
			if ii < len(lastFields) && lastFields[ii] {
				return nil, nil, nil // верная картинка заморожена
			}
			if maxAttempts > 0 && used[ii] >= maxAttempts {
				return nil, nil, nil // попытки по картинке закончились
			}
		}
		fieldAttempts = make([]int, maxImg+1)
		copy(fieldAttempts, used)
		for ii := 0; ii <= maxImg; ii++ {
			if cur[ii] {
				fieldAttempts[ii]++
			}
		}
		newArr = nil
	} else if isArray {
		// Попытка по пропуску — это отправка, в которой значение ЭТОГО пропуска
		// изменилось. Блок отправляется целиком (каждый щелчок по пропуску шлёт
		// весь массив), поэтому «ответил на другой пропуск» не должен тратить
		// попытку этого: иначе счётчики накручиваются на все заполненные поля.
		used := make([]int, len(newArr))
		prev := make([]string, len(newArr))
		for k, pa := range priorAnswers {
			var arr []json.RawMessage
			if json.Unmarshal(pa, &arr) != nil {
				continue
			}
			touched := make([]bool, len(used))
			for i, v := range arr {
				if i >= len(used) || !fieldFilled(v) {
					continue
				}
				s := strings.TrimSpace(string(v))
				if s != prev[i] {
					used[i]++
					prev[i] = s
					touched[i] = true
				}
			}
			// Повторный выбор того же варианта тоже тратит попытку:
			// в истории он отмечен фокусом, хотя значение не изменилось.
			if k < len(priorFocus) {
				f := priorFocus[k]
				if f >= 0 && f < len(used) && !touched[f] && f < len(arr) && fieldFilled(arr[f]) {
					used[f]++
				}
			}
		}
		// Какие поля этой отправки тратят попытку: изменённые + поле фокуса.
		cur := make([]bool, len(newArr))
		for i, v := range newArr {
			if !fieldFilled(v) {
				continue
			}
			if i == focus || strings.TrimSpace(string(v)) != prev[i] {
				cur[i] = true
			}
		}
		for i := range newArr {
			if !cur[i] {
				continue
			}
			if i < len(lastFields) && lastFields[i] {
				return nil, nil, nil // верный пропуск заморожен
			}
			if maxAttempts > 0 && used[i] >= maxAttempts {
				return nil, nil, nil // попытки по этому пропуску закончились
			}
		}
		fieldAttempts = make([]int, len(used))
		copy(fieldAttempts, used)
		for i := range newArr {
			if cur[i] {
				fieldAttempts[i]++
			}
		}
	} else if maxAttempts > 0 && n > maxAttempts {
		return nil, nil, nil // попытки закончились (лимит на блок)
	}

	var (
		media        any
		s            Submission
		comment      sql.NullString
		storedFields []byte
		score        sql.NullInt64
		checked      sql.NullTime
	)
	if mediaPath != "" {
		media = mediaPath
	}
	var focusVal any
	if focus >= 0 {
		focusVal = focus
	}
	err = db.QueryRowContext(ctx, `
		insert into submission (student_id, lesson_id, block_id, attempt, is_teacher, answer, field_results, media_path, status, focus_field)
		values ($1, $3, $2, $4, $5, $6, $7, $8, $9, $10)
		returning id, student_id, lesson_id, block_id, attempt, is_teacher, answer, field_results, media_path,
		          status, score, teacher_comment, created_at, checked_at`,
		studentID, blockID, lessonID, n, false, answer, fieldResults, media, status, focusVal).
		Scan(&s.ID, &s.StudentID, &s.LessonID, &s.BlockID, &s.Attempt, &s.IsTeacher, &s.Answer, &storedFields, &media,
			&s.Status, &score, &comment, &s.CreatedAt, &checked)
	if err != nil {
		return nil, nil, err
	}
	s.FieldResults = storedFields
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
	return &s, fieldAttempts, nil
}

// InsertTeacherSubmission — демо-ответ учителя за ученика. По умолчанию
// (spendsAttempt = false) попытки ученика НЕ расходуются: запись идёт с
// attempt = 0 и is_teacher = true, лимиты не проверяются. В демо-режиме
// (spendsAttempt = true) ответ проходит обычный путь InsertSubmission
// (включая демо-строки в подсчёт попыток) и помечается is_teacher.
func (db *DB) InsertTeacherSubmission(ctx context.Context, studentID, lessonID, blockID int64,
	answer []byte, fieldResults []byte, status string, maxAttempts int, _ bool, focus int, blockType string,
) (*Submission, []int, error) {
	// Демо-ответ учителя — обычная попытка ученика: считается в лимите и в
	// точках — просто помечается is_teacher для истории.
	sub, fieldAttempts, err := db.InsertSubmission(ctx, studentID, lessonID, blockID,
		answer, fieldResults, "", status, maxAttempts, true, focus, blockType)
	if err != nil || sub == nil {
		return sub, fieldAttempts, err
	}
	if _, err := db.ExecContext(ctx, `update submission set is_teacher = true where id = $1`, sub.ID); err != nil {
		return nil, nil, err
	}
	sub.IsTeacher = true
	return sub, fieldAttempts, nil
}

// fieldFilled — значение поля считаем «отправленным», если оно не пустое:
// не null, не пустая строка и не пустой массив (0 — валидный индекс варианта).
func fieldFilled(raw json.RawMessage) bool {
	s := strings.TrimSpace(string(raw))
	return s != "" && s != "null" && s != `""` && s != "[]"
}