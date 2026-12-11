-- Индекс поля, выбранного вручную в этой отправке (нужен, чтобы повторный
-- выбор того же варианта тоже считался попыткой).
alter table submission add column if not exists focus_field int;
