-- Обложка папки курсов
alter table course_folder add column if not exists cover_url text not null default '';
