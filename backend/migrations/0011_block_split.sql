alter table block add column if not exists split_with_prev boolean not null default false;

-- сохранить уже существующие развороты: первое задание сразу после условия
with ordered as (
  select id, lesson_id, type,
         lag(type) over (partition by lesson_id order by position, id) as prev_type
  from block
)
update block b
set split_with_prev = true
from ordered o
where b.id = o.id
  and o.prev_type in ('image_stack', 'carousel', 'article', 'text', 'gif')
  and o.type in ('test','true_false','cloze','word_bank','sentence','text_order','match_words','columns','unscramble','drag_word_image','enter_word_image','select_word_image','essay','voice');
