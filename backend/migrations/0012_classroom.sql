-- Интерактивный класс: класс, участники, закреплённый урок, ДЗ, комментарии,
-- чат комнаты и присутствие. Применяется вручную на уже поднятой БД.
create table if not exists class (
  id               bigserial primary key,
  teacher_id       bigint not null references teacher(id) on delete cascade,
  name             text not null,
  code             text unique not null,
  pinned_lesson_id bigint references lesson(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists class_teacher_idx on class (teacher_id, id);

create table if not exists class_student (
  class_id  bigint not null references class(id) on delete cascade,
  student_id bigint not null references student(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (class_id, student_id)
);
create index if not exists class_student_student_idx on class_student (student_id);

create table if not exists class_homework (
  id           bigserial primary key,
  class_id     bigint not null references class(id) on delete cascade,
  student_id   bigint not null references student(id) on delete cascade,
  lesson_id    bigint not null references lesson(id) on delete cascade,
  block_ids    jsonb not null default '[]',
  status       text not null default 'assigned'
    check (status in ('assigned','submitted','revision','done')),
  submitted_at timestamptz,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (class_id, student_id, lesson_id)
);

create table if not exists class_comment (
  id          bigserial primary key,
  class_id    bigint not null references class(id) on delete cascade,
  student_id  bigint not null references student(id) on delete cascade,
  block_id    bigint not null references block(id) on delete cascade,
  target_id   text not null default '',
  teacher_id  bigint not null references teacher(id) on delete cascade,
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists class_comment_student_idx on class_comment (class_id, student_id, block_id);

create table if not exists class_chat (
  id         bigserial primary key,
  class_id   bigint not null references class(id) on delete cascade,
  role       text not null check (role in ('teacher','student')),
  student_id bigint references student(id) on delete set null,
  author     text not null default '',
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists class_chat_class_idx on class_chat (class_id, id);

create table if not exists class_presence (
  class_id   bigint not null references class(id) on delete cascade,
  student_id bigint not null references student(id) on delete cascade,
  last_seen  timestamptz not null default now(),
  in_room    boolean not null default false,
  primary key (class_id, student_id)
);
