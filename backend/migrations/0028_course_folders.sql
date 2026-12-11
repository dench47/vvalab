-- Папки для объединения курсов/учебников на странице «Курсы».
create table if not exists course_folder (
  id         bigserial primary key,
  teacher_id bigint not null references teacher (id) on delete cascade,
  name       text not null default 'Папка',
  position   int not null default 0,
  created_at timestamptz not null default now()
);

alter table course add column if not exists folder_id bigint references course_folder (id) on delete set null;
create index if not exists course_folder_id_idx on course (folder_id);
