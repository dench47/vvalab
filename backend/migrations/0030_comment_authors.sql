-- Комментарии к полям: автор (учитель/ученик) и голосовые комментарии.
alter table class_comment add column if not exists author_role text not null default 'teacher';
alter table class_comment add column if not exists student_author_id bigint not null default 0;
alter table class_comment add column if not exists audio_url text not null default '';
alter table class_comment add column if not exists audio_seconds int not null default 0;
