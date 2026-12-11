-- Уведомления учителю (колокольчик): сдача ДЗ на проверку и т.п.
create table if not exists notification (
  id bigserial primary key,
  teacher_id bigint not null,
  kind text not null,
  title text not null,
  text text not null,
  link text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notification_teacher_idx on notification (teacher_id, read_at);
