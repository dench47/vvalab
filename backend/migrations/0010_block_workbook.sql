-- Упражнения для ДЗ: флаг блока — блок принадлежит «рабочей тетради» урока
-- (поверхность «Упражнения для ДЗ» в комнате), а не ленте секций.
alter table block add column if not exists workbook boolean not null default false;
