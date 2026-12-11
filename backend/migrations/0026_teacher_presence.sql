-- Присутствие учителя в комнате класса: ученик видит аватар учителя только когда тот реально в классе.
alter table class add column if not exists teacher_seen timestamptz;
