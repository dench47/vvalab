// Подписчики телеграм-уведомлений: каждый, кто нажал боту /start
// (разработчик для теста, преподаватель для работы).
package store

import "context"

// AddTgSubscriber — подписать чат (повторный /start обновляет имя).
func (db *DB) AddTgSubscriber(ctx context.Context, chatID int64, name string) error {
	_, err := db.ExecContext(ctx, `
		insert into tg_subscriber (chat_id, name) values ($1, $2)
		on conflict (chat_id) do update set name = excluded.name`, chatID, name)
	return err
}

// RemoveTgSubscriber — отписать чат (/stop).
func (db *DB) RemoveTgSubscriber(ctx context.Context, chatID int64) error {
	_, err := db.ExecContext(ctx, `delete from tg_subscriber where chat_id = $1`, chatID)
	return err
}

// TgSubscribers — все подписанные чаты для рассылки уведомлений.
func (db *DB) TgSubscribers(ctx context.Context) ([]int64, error) {
	rows, err := db.QueryContext(ctx, `select chat_id from tg_subscriber order by created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
