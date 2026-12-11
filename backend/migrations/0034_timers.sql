-- Таймер на домашнюю работу: длительность задаёт учитель, старт фиксируется
-- у ученика на сервере, чтобы обновление страницы не обнуляло время.
alter table class_homework add column if not exists timer_seconds int not null default 0;
alter table class_homework add column if not exists timer_started_at timestamptz;

-- Таймер на конкретное упражнение: длительность хранится в block.settings.timeLimitSec,
-- здесь — момент старта у конкретного ученика класса.
create table if not exists block_timer (
	class_id   bigint not null,
	student_id bigint not null,
	block_id   bigint not null,
	started_at timestamptz not null default now(),
	primary key (class_id, student_id, block_id)
);
