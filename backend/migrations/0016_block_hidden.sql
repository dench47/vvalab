-- Скрытие упражнения от ученика (учитель видит его в комнате).
alter table block add column if not exists hidden boolean not null default false;
