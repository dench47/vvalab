// Личный словарь ученика/учителя.
package store

import (
	"context"
	"time"
)

type DictionaryWord struct {
	ID          int64     `json:"id"`
	Word        string    `json:"word"`
	Translation string    `json:"translation"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
}

const dictionaryCols = `id, word, translation, status, created_at`

func (db *DB) ListDictionary(ctx context.Context, ownerType string, ownerID int64) ([]DictionaryWord, error) {
	rows, err := db.QueryContext(ctx, `select `+dictionaryCols+` from dictionary_word
		where owner_type = $1 and owner_id = $2 order by created_at, id`, ownerType, ownerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []DictionaryWord{}
	for rows.Next() {
		var w DictionaryWord
		if err := rows.Scan(&w.ID, &w.Word, &w.Translation, &w.Status, &w.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

// DictionaryWordExists — есть ли уже такое слово у владельца (дедуп по слову).
func (db *DB) DictionaryWordExists(ctx context.Context, ownerType string, ownerID int64, word string) (bool, error) {
	var ok bool
	err := db.QueryRowContext(ctx, `select exists(select 1 from dictionary_word
		where owner_type = $1 and owner_id = $2 and lower(word) = lower($3))`,
		ownerType, ownerID, word).Scan(&ok)
	return ok, err
}

func (db *DB) AddDictionaryWord(ctx context.Context, ownerType string, ownerID int64, word, translation string) (*DictionaryWord, error) {
	var w DictionaryWord
	err := db.QueryRowContext(ctx, `insert into dictionary_word (owner_type, owner_id, word, translation)
		values ($1,$2,$3,$4)
		on conflict (owner_type, owner_id, lower(word))
		do update set translation = excluded.translation, status = 'learning'
		returning `+dictionaryCols,
		ownerType, ownerID, word, translation).Scan(&w.ID, &w.Word, &w.Translation, &w.Status, &w.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &w, nil
}

func (db *DB) UpdateDictionaryWord(ctx context.Context, ownerType string, ownerID, id int64, translation, status string) (*DictionaryWord, error) {
	var w DictionaryWord
	err := db.QueryRowContext(ctx, `update dictionary_word set
		translation = coalesce(nullif($4,''), translation),
		status = coalesce(nullif($5,''), status)
		where id = $1 and owner_type = $2 and owner_id = $3
		returning `+dictionaryCols, id, ownerType, ownerID, translation, status).Scan(&w.ID, &w.Word, &w.Translation, &w.Status, &w.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &w, nil
}

func (db *DB) DeleteDictionaryWord(ctx context.Context, ownerType string, ownerID, id int64) error {
	_, err := db.ExecContext(ctx, `delete from dictionary_word where id = $1 and owner_type = $2 and owner_id = $3`, id, ownerType, ownerID)
	return err
}
