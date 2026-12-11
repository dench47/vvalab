create table if not exists class_lesson_finish (
  class_id bigint not null references class(id) on delete cascade,
  lesson_id bigint not null references lesson(id) on delete cascade,
  rating smallint not null default 0,
  finished_at timestamptz not null default now(),
  primary key (class_id, lesson_id)
);
