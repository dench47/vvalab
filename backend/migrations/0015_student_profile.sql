-- Профиль ученика: аватар и контактные данные, которые он может менять сам.
alter table student add column if not exists avatar_url text not null default '';
alter table student add column if not exists email text not null default '';
alter table student add column if not exists phone text not null default '';
