-- Подписчики телеграм-уведомлений: /start боту добавляет чат (разработчик
-- для теста, преподаватель — для работы), уведомления школы рассылаются всем.
create table if not exists tg_subscriber (
    chat_id    bigint primary key,
    name       text not null default '',
    created_at timestamptz not null default now()
);
