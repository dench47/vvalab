-- Присутствие в комнате по клиентам (вкладка/устройство): «в классе» = есть хотя бы один живой клиент.
create table if not exists class_room_client (
  class_id  bigint not null,
  role      text not null check (role in ('teacher', 'student')),
  user_id   bigint not null,
  client_id text not null,
  seen      timestamptz not null default now(),
  primary key (class_id, role, user_id, client_id)
);
create index if not exists class_room_client_seen_idx on class_room_client (seen);

-- Старые флаги больше не нужны
update class_presence set in_room = false, room_seen = null where in_room = true;
update class set teacher_seen = null where teacher_seen is not null;
