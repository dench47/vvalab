-- Если домашка была выдана по уроку, урок должен быть прикреплён к классу,
-- иначе в «Другом уроке» он выглядит закрытым (иконка глаза, серый).
insert into class_lesson (class_id, lesson_id)
select distinct class_id, lesson_id from class_homework where lesson_id is not null
on conflict do nothing;
