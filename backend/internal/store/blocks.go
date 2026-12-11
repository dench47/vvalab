// Блоки урока: CRUD и порядок. payload/answer уже отвалидированы (internal/blocks).
package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

const blockCols = `id, lesson_id, type, payload, answer, position, max_attempts, workbook, hidden, settings, split_with_prev`

func scanBlock(row interface{ Scan(...any) error }) (*Block, error) {
	b := &Block{}
	var answer any // jsonb NULL не сканируется в []byte напрямую
	if err := row.Scan(&b.ID, &b.LessonID, &b.Type, &b.Payload, &answer, &b.Position, &b.MaxAttempts, &b.Workbook, &b.Hidden, &b.Settings, &b.SplitWithPrev); err != nil {
		return nil, err
	}
	switch v := answer.(type) {
	case []byte:
		b.Answer = json.RawMessage(v)
	case string:
		b.Answer = json.RawMessage(v)
	}
	return b, nil
}

func (db *DB) ListBlocks(ctx context.Context, lessonID int64) ([]Block, error) {
	rows, err := db.QueryContext(ctx,
		`select `+blockCols+` from block where lesson_id = $1 order by position, id`, lessonID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Block
	for rows.Next() {
		b, err := scanBlock(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *b)
	}
	return out, rows.Err()
}

// MoveBlock переносит блок в другой урок (в конец) и отдаёт обновлённый блок.
func (db *DB) MoveBlock(ctx context.Context, blockID, lessonID int64) (*Block, error) {
	var b *Block
	err := withTx(ctx, db, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx,
			`select `+blockCols+` from block where id = $1`, blockID).Scan(&b.ID, &b.LessonID, &b.Type, &b.Payload, &b.Answer, &b.Position, &b.MaxAttempts, &b.Workbook, &b.Hidden, &b.Settings, &b.SplitWithPrev); err != nil {
			return err
		}
		var pos int
		if err := tx.QueryRowContext(ctx,
			`select coalesce(max(position), 0) + 1 from block where lesson_id = $1`, lessonID).Scan(&pos); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx,
			`update block set lesson_id = $1, position = $2 where id = $3`, lessonID, pos, blockID); err != nil {
			return err
		}
		b.LessonID = lessonID
		b.Position = pos
		return nil
	})
	return b, err
}

// CreateBlock добавляет блок. afterID задаёт позицию: -1 = в конец урока,
// 0 = в начало, >0 = сразу после блока-якоря (позиции последующих сдвигаются).
func (db *DB) CreateBlock(ctx context.Context, lessonID int64, typ string, payload, answer []byte, maxAttempts int, workbook bool, splitWithPrev bool, afterID int64) (*Block, error) {
	var ans any
	if answer != nil {
		ans = answer
	}
	if maxAttempts < 0 {
		maxAttempts = 1
	}
	var b *Block
	err := withTx(ctx, db, func(tx *sql.Tx) error {
		var pos int
		switch {
		case afterID < 0:
			if err := tx.QueryRowContext(ctx,
				`select coalesce(max(position), 0) + 1 from block where lesson_id = $1`, lessonID).Scan(&pos); err != nil {
				return err
			}
		case afterID == 0:
			if _, err := tx.ExecContext(ctx,
				`update block set position = position + 1 where lesson_id = $1`, lessonID); err != nil {
				return err
			}
			pos = 1
		default:
			var after int
			err := tx.QueryRowContext(ctx,
				`select position from block where id = $1 and lesson_id = $2`, afterID, lessonID).Scan(&after)
			if errors.Is(err, sql.ErrNoRows) {
				return errAnchorNotFound
			}
			if err != nil {
				return err
			}
			pos = after + 1
			if _, err := tx.ExecContext(ctx,
				`update block set position = position + 1 where lesson_id = $1 and position >= $2`, lessonID, pos); err != nil {
				return err
			}
		}
		var err error
		b, err = scanBlock(tx.QueryRowContext(ctx, `
			insert into block (lesson_id, type, payload, answer, position, max_attempts, workbook, split_with_prev)
			values ($1, $2, $3, $4, $5, $6, $7, $8)
			returning `+blockCols, lessonID, typ, payload, ans, pos, maxAttempts, workbook, splitWithPrev))
		return err
	})
	if err != nil {
		return nil, err
	}
	return b, nil
}

// errAnchorNotFound — блок-якорь для вставки не найден в этом уроке.
var errAnchorNotFound = errors.New("блок-якорь не найден")

// UpdateBlock меняет тип/payload/answer/попытки. Смена шаблона допустима:
// валидация нового payload/answer уже прошла в internal/blocks.
func (db *DB) UpdateBlock(ctx context.Context, id int64, typ string, payload, answer []byte, maxAttempts int) (*Block, error) {
	var ans any
	if answer != nil {
		ans = answer
	}
	if maxAttempts < 0 {
		maxAttempts = 1
	}
	b, err := scanBlock(db.QueryRowContext(ctx, `
		update block set type = $2, payload = $3, answer = $4, max_attempts = $5 where id = $1
		returning `+blockCols, id, typ, payload, ans, maxAttempts))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return b, err
}

func (db *DB) DeleteBlock(ctx context.Context, id int64) (bool, error) {
	tag, err := db.ExecContext(ctx, `delete from block where id = $1`, id)
	if err != nil {
		return false, err
	}
	affected, err := tag.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (db *DB) ReorderBlocks(ctx context.Context, lessonID int64, ids []int64) error {
	return withTx(ctx, db, func(tx *sql.Tx) error {
		for i, id := range ids {
			if _, err := tx.ExecContext(ctx,
				`update block set position = $3 where id = $1 and lesson_id = $2`, id, lessonID, i+1); err != nil {
				return err
			}
		}
		return nil
	})
}

// BlockByID — блок без проверки доступа (доступ проверяет вызывающий слой).
func (db *DB) BlockByID(ctx context.Context, id int64) (*Block, error) {
	b, err := scanBlock(db.QueryRowContext(ctx,
		`select `+blockCols+` from block where id = $1`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return b, err
}

// CountLessonBlocks — сколько упражнений уже есть в уроке (для ИИ-наполнения).
func (db *DB) CountLessonBlocks(ctx context.Context, lessonID int64) (int, error) {
	var n int
	err := db.QueryRowContext(ctx, `select count(*) from block where lesson_id = $1`, lessonID).Scan(&n)
	return n, err
}

// CountLessonImageBlocks — есть ли в уроке задание с картинкой.
func (db *DB) CountLessonImageBlocks(ctx context.Context, lessonID int64) (int, error) {
	var n int
	err := db.QueryRowContext(ctx, `select count(*) from block where lesson_id = $1 and type = 'select_word_image'`, lessonID).Scan(&n)
	return n, err
}

// SetBlockSettings — настройки упражнения + скрытость.
func (db *DB) SetBlockSettings(ctx context.Context, id int64, settings []byte, hidden bool) (*Block, error) {
	b, err := scanBlock(db.QueryRowContext(ctx, `
		update block set settings = $2, hidden = $3 where id = $1
		returning `+blockCols, id, settings, hidden))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return b, err
}

// SetBlockHidden — скрыть/показать упражнение ученикам.
func (db *DB) SetBlockHidden(ctx context.Context, id int64, hidden bool) (*Block, error) {
	b, err := scanBlock(db.QueryRowContext(ctx, `
		update block set hidden = $2 where id = $1 returning `+blockCols, id, hidden))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return b, err
}

// SetBlockSplit — включить/выключить разворот упражнения справа от условия.
func (db *DB) SetBlockSplit(ctx context.Context, id int64, split bool) (*Block, error) {
	b, err := scanBlock(db.QueryRowContext(ctx, `
		update block set split_with_prev = $2 where id = $1
		returning `+blockCols, id, split))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return b, err
}
