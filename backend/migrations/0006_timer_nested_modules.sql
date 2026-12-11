-- Таймер урока (симуляция ЕГЭ/TOEFL): лимит в секундах, 0 = без лимита.
alter table lesson add column if not exists time_limit_sec int not null default 0;

-- Старт прохождения урока учеником: точка отсчёта таймера (первое открытие).
create table if not exists lesson_start (
    student_id bigint not null references student(id) on delete cascade,
    lesson_id  bigint not null references lesson(id) on delete cascade,
    started_at timestamptz not null default now(),
    primary key (student_id, lesson_id)
);

-- Вложенность: модуль может содержать секции (курс → модуль → секция → урок).
-- parent_id = null — корневой модуль; секция наследует course_id родителя.
alter table module add column if not exists parent_id bigint references module(id) on delete cascade;
create index if not exists module_parent_idx on module(parent_id);
