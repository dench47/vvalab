create table if not exists homework_draft (
  class_id bigint not null references class(id) on delete cascade,
  student_id bigint not null references student(id) on delete cascade,
  block_id bigint not null references block(id) on delete cascade,
  answer jsonb not null,
  updated_by text not null default 'student',
  updated_at timestamptz not null default now(),
  primary key (class_id, student_id, block_id)
);
