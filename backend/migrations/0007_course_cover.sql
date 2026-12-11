-- Обложка курса (плитка на странице «Курсы»); пусто — плитка с монограммой.
alter table course add column if not exists cover_url text not null default '';

-- Когда задано ДЗ (для статусов в «Обучении» ученика).
alter table assignment add column if not exists created_at timestamptz not null default now();
