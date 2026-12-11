-- Отдельная метка «в комнате класса»: страницы вне комнаты не должны продлевать присутствие.
alter table class_presence add column if not exists room_seen timestamptz;
update class_presence set in_room = false, room_seen = null where in_room = true;
