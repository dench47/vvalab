-- Картинка раздела материала (у каждого раздела своя плитка).
alter table module add column if not exists cover_url text not null default '';
