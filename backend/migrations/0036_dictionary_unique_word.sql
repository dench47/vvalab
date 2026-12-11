-- В словаре не может быть двух строк с одним словом (даже с разными переводами).
-- Оставляем самое раннее добавление, дубликаты удаляем.
delete from dictionary_word a
using dictionary_word b
where a.owner_type = b.owner_type
  and a.owner_id = b.owner_id
  and lower(a.word) = lower(b.word)
  and a.id > b.id;
drop index if exists dictionary_word_uniq;
create unique index if not exists dictionary_word_uniq_word
  on dictionary_word (owner_type, owner_id, lower(word));
