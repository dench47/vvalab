-- Ручной порядок домашних работ в классе (перетаскивание в комнате).
alter table class_homework add column if not exists sort_order bigint not null default 0;
update class_homework set sort_order = id where sort_order = 0;
create index if not exists class_homework_order_idx on class_homework (class_id, sort_order desc, id desc);
