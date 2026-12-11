-- Вход ученика по email и паролю: ученик сам не регистрируется,
-- его создаёт учитель (вручную или по ссылке-приглашению).
alter table student add column if not exists password_hash text not null default '';

-- одна почта — один аккаунт (пустые почты не считаются)
create unique index if not exists student_email_uniq
  on student (lower(email)) where email <> '';

-- ссылка-приглашение в класс: учитель копирует её и отправляет ученику
create table if not exists student_invite (
  id         bigserial primary key,
  class_id   bigint references class(id) on delete cascade,
  code       text unique not null,
  created_at timestamptz not null default now()
);
