// Курсы → модули → уроки: CRUD и порядок (position перенумеровывается при reorder).
package store

import (
	"context"
	"strconv"
	"strings"
	"encoding/json"
	"database/sql"
	"errors"
)

func scanCourse(row interface{ Scan(...any) error }) (*Course, error) {
	c := &Course{}
	if err := row.Scan(&c.ID, &c.Title, &c.Description, &c.Position, &c.Archived, &c.CoverURL, &c.FolderID); err != nil {
		return nil, err
	}
	return c, nil
}

func (db *DB) ListCourses(ctx context.Context) ([]Course, error) {
	rows, err := db.QueryContext(ctx,
		`select id, title, description, position, archived, cover_url, folder_id from course order by position, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Course
	for rows.Next() {
		c, err := scanCourse(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *c)
	}
	return out, rows.Err()
}

func (db *DB) CreateCourse(ctx context.Context, title, description string) (*Course, error) {
	return scanCourse(db.QueryRowContext(ctx, `
		insert into course (title, description, position)
		values ($1, $2, (select coalesce(max(position), 0) + 1 from course))
		returning id, title, description, position, archived, cover_url, folder_id`, title, description))
}

func (db *DB) UpdateCourse(ctx context.Context, id int64, title, description, coverURL string) (*Course, error) {
	c, err := scanCourse(db.QueryRowContext(ctx, `
		update course set title = $2, description = $3, cover_url = $4 where id = $1
		returning id, title, description, position, archived, cover_url, folder_id`, id, title, description, coverURL))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return c, err
}

func (db *DB) DeleteCourse(ctx context.Context, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from course where id = $1`, id)
	if err != nil {
		return false, err
	}
	affected, err := tag.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

// ReorderCourses перенумеровывает position по порядку ids.
func (db *DB) ReorderCourses(ctx context.Context, ids []int64) error {
	return withTx(ctx, db, func(tx *sql.Tx) error { return reorder(ctx, tx, `course`, ids) })
}

func reorder(ctx context.Context, q interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, table string, ids []int64,
) error {
	for i, id := range ids {
		if _, err := q.ExecContext(ctx,
			`update `+table+` set position = $2 where id = $1`, id, i+1); err != nil {
			return err
		}
	}
	return nil
}

func withTx(ctx context.Context, db *DB, fn func(tx *sql.Tx) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := fn(tx); err != nil {
		_ = tx.Rollback()
		return err
	}
	return tx.Commit()
}

// CourseTree — курс целиком: модули с уроками (для страницы курса).
type ModuleTree struct {
	Module
	Lessons []Lesson `json:"lessons"`
}

type CourseTree struct {
	Course
	Modules []ModuleTree `json:"modules"`
}

func (db *DB) GetCourseTree(ctx context.Context, courseID int64) (*CourseTree, error) {
	c, err := scanCourse(db.QueryRowContext(ctx,
		`select id, title, description, position, archived, cover_url, folder_id from course where id = $1`, courseID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	tree := &CourseTree{Course: *c, Modules: []ModuleTree{}}

	rows, err := db.QueryContext(ctx,
		`select id, course_id, title, position, coalesce(parent_id, 0), cover_url
		 from module where course_id = $1 order by position, id`, courseID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	moduleIDs := make([]int64, 0, 8)
	for rows.Next() {
		var m Module
		if err := rows.Scan(&m.ID, &m.CourseID, &m.Title, &m.Position, &m.ParentID, &m.CoverURL); err != nil {
			return nil, err
		}
		tree.Modules = append(tree.Modules, ModuleTree{Module: m, Lessons: []Lesson{}})
		moduleIDs = append(moduleIDs, m.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(moduleIDs) == 0 {
		return tree, nil
	}

	lessons, err := db.QueryContext(ctx, `
		select id, module_id, title, position, published, time_limit_sec, cover_url
		from lesson where module_id = any($1) order by position, id`, moduleIDs)
	if err != nil {
		return nil, err
	}
	defer lessons.Close()
	byModule := map[int64][]Lesson{}
	for lessons.Next() {
		var l Lesson
		if err := lessons.Scan(&l.ID, &l.ModuleID, &l.Title, &l.Position, &l.Published, &l.TimeLimitSec, &l.CoverURL); err != nil {
			return nil, err
		}
		byModule[l.ModuleID] = append(byModule[l.ModuleID], l)
	}
	if err := lessons.Err(); err != nil {
		return nil, err
	}
	for i := range tree.Modules {
		if ls := byModule[tree.Modules[i].ID]; ls != nil {
			tree.Modules[i].Lessons = ls
		} // модулей без уроков оставляем пустым списком, не null
	}
	return tree, nil
}

// CreateModule — новый модуль (parentID = 0) или секция внутри модуля.
func (db *DB) CreateModule(ctx context.Context, courseID int64, title string, parentID int64) (*Module, error) {
	m := &Module{}
	err := db.QueryRowContext(ctx, `
		insert into module (course_id, title, position, parent_id)
		values ($1, $2, (select coalesce(max(position), 0) + 1 from module where course_id = $1),
		        nullif($3, 0))
		returning id, course_id, title, position, coalesce(parent_id, 0), cover_url`, courseID, title, parentID).
		Scan(&m.ID, &m.CourseID, &m.Title, &m.Position, &m.ParentID, &m.CoverURL)
	if err != nil {
		return nil, err
	}
	return m, nil
}

// GetModule — модуль по id (nil — не найден).
func (db *DB) GetModule(ctx context.Context, id int64) (*Module, error) {
	m := &Module{}
	err := db.QueryRowContext(ctx, `
		select id, course_id, title, position, coalesce(parent_id, 0), cover_url from module where id = $1`, id).
		Scan(&m.ID, &m.CourseID, &m.Title, &m.Position, &m.ParentID, &m.CoverURL)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return m, nil
}

// UpdateModule — новое название и/или картинка (coverURL = nil — не трогать).
func (db *DB) UpdateModule(ctx context.Context, id int64, title string, coverURL *string) (*Module, error) {
	m := &Module{}
	err := db.QueryRowContext(ctx, `
		update module set title = $2, cover_url = coalesce($3, cover_url) where id = $1
		returning id, course_id, title, position, coalesce(parent_id, 0), cover_url`, id, title, coverURL).
		Scan(&m.ID, &m.CourseID, &m.Title, &m.Position, &m.ParentID, &m.CoverURL)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return m, err
}

func (db *DB) DeleteModule(ctx context.Context, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from module where id = $1`, id)
	if err != nil {
		return false, err
	}
	affected, err := tag.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (db *DB) ReorderModules(ctx context.Context, courseID int64, ids []int64) error {
	return withTx(ctx, db, func(tx *sql.Tx) error {
		for i, id := range ids {
			if _, err := tx.ExecContext(ctx,
				`update module set position = $3 where id = $1 and course_id = $2`, id, courseID, i+1); err != nil {
				return err
			}
		}
		return nil
	})
}

func (db *DB) CreateLesson(ctx context.Context, moduleID int64, title string) (*Lesson, error) {
	l := &Lesson{}
	err := db.QueryRowContext(ctx, `
		insert into lesson (module_id, title, position, published)
		values ($1, $2, (select coalesce(max(position), 0) + 1 from lesson where module_id = $1), true)
		returning id, module_id, title, position, published, time_limit_sec`, moduleID, title).
		Scan(&l.ID, &l.ModuleID, &l.Title, &l.Position, &l.Published, &l.TimeLimitSec)
	if err != nil {
		return nil, err
	}
	return l, nil
}

// LessonWithCourse — урок + id его курса (для страницы конструктора).
type LessonWithCourse struct {
	Lesson
	CourseID int64 `json:"courseId"`
}

func (db *DB) GetLesson(ctx context.Context, id int64) (*LessonWithCourse, error) {
	l := &LessonWithCourse{}
	err := db.QueryRowContext(ctx, `
		select l.id, l.module_id, l.title, l.position, l.published, l.time_limit_sec, m.course_id,
		       l.cover_url, l.description, l.tags, l.options
		from lesson l join module m on m.id = l.module_id
		where l.id = $1`, id).
		Scan(&l.ID, &l.ModuleID, &l.Title, &l.Position, &l.Published, &l.TimeLimitSec, &l.CourseID,
		     &l.CoverURL, &l.Description, &l.Tags, &l.Options)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return l, nil
}

// UpdateLesson — заголовок, публикация, лимит; coverURL = nil — не трогать.
func (db *DB) UpdateLesson(ctx context.Context, id int64, title string, published bool, timeLimitSec int, coverURL *string, description *string, tags, options json.RawMessage) (*Lesson, error) {
	l := &Lesson{}
	err := db.QueryRowContext(ctx, `
		update lesson set title = $2, published = $3, time_limit_sec = $4, cover_url = coalesce($5, cover_url),
		       description = coalesce($6, description),
		       tags = coalesce($7, tags),
		       options = coalesce($8, options)
		where id = $1
		returning id, module_id, title, position, published, time_limit_sec, cover_url, description, tags, options`,
		id, title, published, timeLimitSec, coverURL, description, tags, options).
		Scan(&l.ID, &l.ModuleID, &l.Title, &l.Position, &l.Published, &l.TimeLimitSec, &l.CoverURL,
		     &l.Description, &l.Tags, &l.Options)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return l, err
}

// DuplicateLesson — копия урока с блоками; targetModuleID = 0 → тот же модуль.
func (db *DB) DuplicateLesson(ctx context.Context, id, targetModuleID int64) (*Lesson, error) {
	src, err := db.GetLesson(ctx, id)
	if err != nil || src == nil {
		return nil, err
	}
	if targetModuleID == 0 {
		targetModuleID = src.ModuleID
	}
	var copy Lesson
	err = withTx(ctx, db, func(tx *sql.Tx) error {
		var moduleOK bool
		if err := tx.QueryRowContext(ctx,
			`select exists(select 1 from module where id = $1)`, targetModuleID).Scan(&moduleOK); err != nil {
			return err
		}
		if !moduleOK {
			return sql.ErrNoRows
		}
		if err := tx.QueryRowContext(ctx, `
			insert into lesson (module_id, title, position, published, time_limit_sec)
			values ($1, $2 || ' (копия)', (select coalesce(max(position),0)+1 from lesson where module_id = $1), true, $3)
			returning id, module_id, title, position, published, time_limit_sec`,
			targetModuleID, src.Title, src.TimeLimitSec).
			Scan(&copy.ID, &copy.ModuleID, &copy.Title, &copy.Position, &copy.Published, &copy.TimeLimitSec); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			insert into block (lesson_id, type, payload, answer, position, max_attempts, settings, split_with_prev)
			select $2, type, payload, answer, position, max_attempts, settings, split_with_prev from block where lesson_id = $1
			order by position`, id, copy.ID)
		return err
	})
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &copy, nil
}

func (db *DB) DeleteLesson(ctx context.Context, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from lesson where id = $1`, id)
	if err != nil {
		return false, err
	}
	affected, err := tag.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (db *DB) ReorderLessons(ctx context.Context, moduleID int64, ids []int64) error {
	return withTx(ctx, db, func(tx *sql.Tx) error {
		for i, id := range ids {
			if _, err := tx.ExecContext(ctx,
				`update lesson set position = $3 where id = $1 and module_id = $2`, id, moduleID, i+1); err != nil {
				return err
			}
		}
		return nil
	})
}

// Brand — имя/бренд учителя для лендинга (публично).
func (db *DB) Brand(ctx context.Context) (string, error) {
	var brand string
	err := db.QueryRowContext(ctx, `select brand_name from teacher order by id limit 1`).Scan(&brand)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return brand, err
}


// ── папки курсов ──────────────────────────────────────────────────────────

func (db *DB) ListCourseFolders(ctx context.Context, teacherID int64) ([]CourseFolder, error) {
	rows, err := db.QueryContext(ctx, `
		select f.id, f.name, f.cover_url, coalesce(array_to_string(array_agg(c.id order by c.position, c.id) filter (where c.id is not null), ','), '')
		from course_folder f
		left join course c on c.folder_id = f.id
		where f.teacher_id = $1
		group by f.id, f.name, f.cover_url, f.position
		order by f.position, f.id`, teacherID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CourseFolder{}
	for rows.Next() {
		var f CourseFolder
		var ids string
		if err := rows.Scan(&f.ID, &f.Name, &f.CoverURL, &ids); err != nil {
			return nil, err
		}
		f.CourseIDs = []int64{}
		if ids != "" {
			for _, s := range strings.Split(ids, ",") {
				if v, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64); err == nil {
					f.CourseIDs = append(f.CourseIDs, v)
				}
			}
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (db *DB) CreateCourseFolder(ctx context.Context, teacherID int64, name string) (*CourseFolder, error) {
	f := &CourseFolder{CourseIDs: []int64{}}
	err := db.QueryRowContext(ctx, `
		insert into course_folder (teacher_id, name, position)
		values ($1, $2, (select coalesce(max(position), 0) + 1 from course_folder where teacher_id = $1))
		returning id, name, cover_url`, teacherID, name).Scan(&f.ID, &f.Name, &f.CoverURL)
	return f, err
}

func (db *DB) RenameCourseFolder(ctx context.Context, teacherID, id int64, name string) error {
	_, err := db.ExecContext(ctx, `update course_folder set name = $3 where id = $1 and teacher_id = $2`, id, teacherID, name)
	return err
}

// SetCourseFolderCover — картинка-обложка папки.
func (db *DB) SetCourseFolderCover(ctx context.Context, teacherID, id int64, coverURL string) error {
	_, err := db.ExecContext(ctx, `update course_folder set cover_url = $3 where id = $1 and teacher_id = $2`, id, teacherID, coverURL)
	return err
}

// DeleteCourseFolder — папка удаляется, курсы остаются и возвращаются в общий список.
func (db *DB) DeleteCourseFolder(ctx context.Context, teacherID, id int64) error {
	if _, err := db.ExecContext(ctx, `update course set folder_id = null where folder_id = $1`, id); err != nil {
		return err
	}
	_, err := db.ExecContext(ctx, `delete from course_folder where id = $1 and teacher_id = $2`, id, teacherID)
	return err
}

func (db *DB) SetCourseFolder(ctx context.Context, courseID int64, folderID *int64) error {
	_, err := db.ExecContext(ctx, `update course set folder_id = $2 where id = $1`, courseID, folderID)
	return err
}

func (db *DB) AddCoursesToFolder(ctx context.Context, teacherID, folderID int64, courseIDs []int64) error {
	if len(courseIDs) == 0 {
		return nil
	}
	_, err := db.ExecContext(ctx, `
		update course set folder_id = $1
		where id = any($2) and exists (select 1 from course_folder f where f.id = $1 and f.teacher_id = $3)`,
		folderID, courseIDs, teacherID)
	return err
}
