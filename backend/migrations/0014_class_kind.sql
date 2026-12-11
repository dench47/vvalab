-- Тип класса: индивидуальный, групповой или марафон.
alter table class add column if not exists kind text not null default 'individual'
  constraint class_kind_chk check (kind in ('individual','group','marathon'));
