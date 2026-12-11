-- Шаблоны блоков.
-- Модель блоков переписана целиком, старые блоки не совместимы: чистим их
-- и заменяем ограничение на тип. Курсы/уроки удаляются отдельно при переносе.
delete from submission;
delete from block;

alter table block drop constraint if exists block_type_chk;
alter table block add constraint block_type_chk check (type in (
  'text', 'article', 'note', 'private_note', 'divider',
  'image_stack', 'carousel', 'gif', 'audio', 'video', 'link', 'embed',
  'test', 'true_false',
  'cloze', 'word_bank', 'sentence', 'text_order', 'match_words', 'columns',
  'wordlist', 'unscramble', 'essay', 'voice',
  'drag_word_image', 'enter_word_image', 'select_word_image'
));
