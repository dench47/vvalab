-- Заметка преподавателя внутри урока: видна только учителю
-- (методические подсказки).
alter table block drop constraint block_type_chk;
alter table block add constraint block_type_chk check (type in
  ('text','image','audio','video','mc','gaps','matching','ordering','open','voice',
   'build','categorize','repeat','note'));
