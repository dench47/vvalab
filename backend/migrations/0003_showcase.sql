-- Этап 3: витрина (публичный лендинг + заявки «стать учеником»),
-- вход ученика по короткому коду, переписка ученик↔учитель.

alter table teacher
  add column tagline   text not null default '',
  add column about     text not null default '',
  add column contacts  text not null default '',
  add column photo_url text not null default '';

-- Заявки с витрины.
create table application (
  id         bigserial primary key,
  name       text not null,
  contact    text not null,
  note       text not null default '',
  status     text not null default 'new'
    constraint application_status_chk check (status in ('new','accepted','declined')),
  student_id bigint references student(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Код входа ученика (короткая альтернатива личной ссылке).
alter table student add column entry_code text unique;

-- Переписка ученик↔учитель в кабинете.
create table message (
  id              bigserial primary key,
  student_id      bigint not null references student(id) on delete cascade,
  sender          text not null constraint message_sender_chk check (sender in ('teacher','student')),
  text            text not null,
  created_at      timestamptz not null default now(),
  read_by_teacher boolean not null default false,
  read_by_student boolean not null default false
);
create index message_student_idx on message (student_id, created_at);
create index message_unread_teacher_idx on message (id) where sender = 'student' and not read_by_teacher;
create index message_unread_student_idx on message (id) where sender = 'teacher' and not read_by_student;
