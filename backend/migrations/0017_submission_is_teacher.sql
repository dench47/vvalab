-- Демо-ответы учителя за ученика: отметка, что отправку сделал учитель.
-- По умолчанию такие ответы не расходуют попытки ученика (attempt = 0 у записи).
alter table submission add column if not exists is_teacher boolean not null default false;
