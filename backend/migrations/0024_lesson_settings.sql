-- Настройки урока из окна «Редактировать урок»: описание, теги, опции оформления.
alter table lesson add column if not exists description text not null default '';
alter table lesson add column if not exists tags jsonb not null default '{}'::jsonb;
alter table lesson add column if not exists options jsonb not null default '{}'::jsonb;
