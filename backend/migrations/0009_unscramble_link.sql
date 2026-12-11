-- Новые типы упражнений: unscramble (собери слово из букв) и
-- link (встроить внешний материал: Wordwall, Genially, страница).
alter table block drop constraint block_type_chk;
alter table block add constraint block_type_chk check (type in
  ('text','image','audio','video','mc','gaps','matching','ordering','open','voice',
   'build','categorize','repeat','note','unscramble','link'));
