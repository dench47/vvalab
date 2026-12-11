// Медиа-файлы уроков (uploads/media). Голоса учеников — отдельная ветка (WP5/6).
package store

import (
	"context"
)

func (db *DB) CreateMedia(ctx context.Context, kind, path, origName string, byteSize int64) (*Media, error) {
	m := &Media{}
	err := db.QueryRowContext(ctx, `
		insert into media (kind, path, orig_name, byte_size)
		values ($1, $2, $3, $4)
		returning id, kind, path, orig_name, byte_size, created_at`,
		kind, path, origName, byteSize).
		Scan(&m.ID, &m.Kind, &m.Path, &m.OrigName, &m.ByteSize, &m.CreatedAt)
	if err != nil {
		return nil, err
	}
	return m, nil
}
