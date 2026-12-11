-- Приглашение: ученик вводит почту → получает 4-значный код
-- письмом → вводит код → аккаунт создаётся и привязывается к классу.
-- Код живёт 15 минут, попыток ввода — 5.
create table if not exists student_signup (
  id          bigserial primary key,
  invite_code text not null,
  email       text not null,
  name        text not null default '',
  code_hash   text not null,
  attempts    int not null default 0,
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now()
);

create index if not exists student_signup_email_idx
  on student_signup (lower(email), invite_code);
