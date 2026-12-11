-- Картинка урока (у уроков внутри раздела свои плитки).
alter table lesson add column if not exists cover_url text not null default '';
