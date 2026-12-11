-- Этап 2: несколько попыток выполнения заданий + новые типы
-- («Собери предложение», «Распредели по колонкам», «Послушай и повтори»).
-- На свежий том применяется после 0001 (docker-entrypoint-initdb.d);
-- на существующий — psql -f вручную.

-- Попытки: у задания их может быть N (0 = без ограничений).
alter table block add column max_attempts int not null default 1
  constraint block_max_attempts_chk check (max_attempts >= 0);

-- Снимаем «одна попытка на задание»: строк в submission теперь по числу попыток.
alter table submission drop constraint submission_attempt_uniq;
create index submission_student_block_idx on submission (student_id, block_id);

-- Новые типы блоков.
alter table block drop constraint block_type_chk;
alter table block add constraint block_type_chk check (type in
  ('text','image','audio','video','mc','gaps','matching','ordering','open','voice',
   'build','categorize','repeat'));
