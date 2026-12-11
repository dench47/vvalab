-- Уроки, которые учитель хотя бы раз прикрепил к классу (для «Другой урок» и доступа ученика).
create table if not exists class_lesson (
  class_id  bigint not null references class (id) on delete cascade,
  lesson_id  bigint not null references lesson (id) on delete cascade,
  added_at  timestamptz not null default now(),
  primary key (class_id, lesson_id)
);
