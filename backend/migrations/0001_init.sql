-- Схема этапа 1 (финализация черновика по плану HANDOFF.md).
-- Применяется автоматически при первом старте Postgres (docker-entrypoint-initdb.d).
-- На уже поднятый том повторно НЕ применяется: для дева пересоздать том
-- (docker compose down -v), для прода — psql -f вручную.

create table teacher (
  id            bigserial primary key,
  email         text unique not null,
  password_hash text not null,                  -- pbkdf2-sha256
  name          text not null default '',       -- имя для приветствия
  brand_name    text not null default '',
  created_at    timestamptz not null default now()
);

create table student (
  id         bigserial primary key,
  name       text not null,
  token      text unique not null,              -- личная ссылка ученика /s/{token}
  note       text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table course (
  id          bigserial primary key,
  title       text not null,
  description text not null default '',
  position    int not null default 0,
  archived    boolean not null default false
);

create table module (
  id        bigserial primary key,
  course_id bigint not null references course(id) on delete cascade,
  title     text not null,
  position  int not null default 0
);
create index module_course_idx on module (course_id, position);

create table lesson (
  id        bigserial primary key,
  module_id bigint not null references module(id) on delete cascade,
  title     text not null,
  position  int not null default 0,
  published boolean not null default false
);
create index lesson_module_idx on lesson (module_id, position);

-- Конструктор урока: упорядоченные блоки. type + payload (контент/варианты) +
-- answer (правильные ответы для автопроверяемых типов; null для открытых).
create table block (
  id        bigserial primary key,
  lesson_id bigint not null references lesson(id) on delete cascade,
  type      text not null,
  payload   jsonb not null default '{}',
  answer    jsonb,
  position  int not null default 0,
  constraint block_type_chk check (type in
    ('text','image','audio','video','mc','gaps','matching','ordering','open','voice'))
);
create index block_lesson_idx on block (lesson_id, position);

-- Доступ ученика к курсу (урок можно назначить и точечно — assignment).
create table course_access (
  student_id bigint not null references student(id) on delete cascade,
  course_id  bigint not null references course(id) on delete cascade,
  primary key (student_id, course_id)
);

create table assignment (
  student_id bigint not null references student(id) on delete cascade,
  lesson_id  bigint not null references lesson(id) on delete cascade,
  due_date   date,
  primary key (student_id, lesson_id)
);

-- Ответы: попытки, автопроверка или очередь учителю. Голос — media_path.
-- Этап 1: одна попытка на задание → unique(student_id, block_id)
-- (в этапе 2 ограничение снимается ради нескольких попыток).
create table submission (
  id              bigserial primary key,
  student_id      bigint not null references student(id) on delete cascade,
  lesson_id       bigint not null references lesson(id) on delete cascade,
  block_id        bigint not null references block(id) on delete cascade,
  attempt         int not null default 1,
  answer          jsonb not null default '{}',
  media_path      text,
  status          text not null default 'pending',
  score           int,
  teacher_comment text,
  created_at      timestamptz not null default now(),
  checked_at      timestamptz,
  constraint submission_status_chk check (status in
    ('pending','auto_ok','auto_fail','graded')),
  constraint submission_attempt_uniq unique (student_id, block_id)
);
create index submission_student_idx on submission (student_id);
create index submission_lesson_idx on submission (lesson_id);
create index submission_block_idx on submission (block_id);
create index submission_pending_idx on submission (created_at)
  where status = 'pending';

-- Расписание занятий учителя (личный календарь).
create table schedule_slot (
  id         bigserial primary key,
  title      text not null,
  starts_at  timestamptz not null,
  minutes    int not null default 60,
  student_id bigint references student(id) on delete set null,
  link_url   text not null default '',          -- Zoom/Meet и т.п.
  note       text not null default '',
  created_at timestamptz not null default now()
);
create index schedule_starts_idx on schedule_slot (starts_at);

create table media (
  id         bigserial primary key,
  kind       text not null,
  path       text not null,
  orig_name  text not null default '',
  byte_size  bigint not null default 0,
  created_at timestamptz not null default now(),
  constraint media_kind_chk check (kind in ('image','audio'))
);
