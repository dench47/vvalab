-- Личный словарь: слова, которые ученик/учитель добавил двойным кликом в уроке.
create table if not exists dictionary_word (
  id          bigserial primary key,
  owner_type  text not null check (owner_type in ('teacher','student')),
  owner_id    bigint not null,
  word        text not null,
  translation text not null,
  status      text not null default 'learning' check (status in ('learning','learned')),
  created_at  timestamptz not null default now()
);
create unique index if not exists dictionary_word_uniq
  on dictionary_word (owner_type, owner_id, lower(word), lower(translation));
create index if not exists dictionary_word_owner on dictionary_word (owner_type, owner_id);
