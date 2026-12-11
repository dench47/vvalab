alter table lesson_zoom add column if not exists meeting_number text not null default '';
alter table lesson_zoom add column if not exists password text not null default '';
update lesson_zoom set meeting_number = meeting_id where meeting_number = '';
