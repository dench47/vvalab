create table if not exists lesson_zoom (
  lesson_id bigint primary key references lesson(id) on delete cascade,
  meeting_id text not null default '',
  join_url text not null,
  created_at timestamptz not null default now()
);
