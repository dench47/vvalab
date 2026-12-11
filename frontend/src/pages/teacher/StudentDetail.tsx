// Карточка ученика: вкладки «Профиль» и «Обучение».
// Профиль — доступ к курсам и ДЗ, ссылка/код, статус. Обучение — сводка
// прогресса и список домашних заданий со статусами. Удаление — отдельно,
// в самом низу (не рядом со статусом).
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ClipboardCopy, MessageCircle, Pause, Play, Trash2 } from "lucide-react";
import { api } from "../../api";
import type { Course, FlatLesson, Student } from "../../types";
import type { LessonProgress } from "../../components/teacher/ProgressTable";

type Access = { courseIds: number[]; lessonIds: number[] };

export default function StudentDetail() {
  const { id } = useParams();
  const [data, setData] = useState<{
    student: Student;
    courses: Course[];
    lessons: FlatLesson[];
    access: Access;
  } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      api.get<Student[]>("/api/students"),
      api.get<Course[]>("/api/courses"),
      api.get<FlatLesson[]>("/api/lessons/published"),
      api.get<Access>(`/api/students/access/${id}`),
    ])
      .then(([students, courses, lessons, access]) => {
        const student = students.find((x) => x.id === Number(id));
        if (!student) throw new Error("ученик не найден");
        setData({ student, courses, lessons, access });
      })
      .catch((e) => setError(e.message));
  }, [id]);

  if (data === null) {
    return <p className="text-ink-soft">{error || "Загружаем…"}</p>;
  }
  return (
    <StudentView
      initial={data}
      onStudent={(s) => setData({ ...data, student: s })}
      onAccess={(a) => setData({ ...data, access: a })}
    />
  );
}

function StudentView({
  initial,
  onStudent,
  onAccess,
}: {
  initial: {
    student: Student;
    courses: Course[];
    lessons: FlatLesson[];
    access: Access;
  };
  onStudent: (s: Student) => void;
  onAccess: (a: Access) => void;
}) {
  const [tab, setTab] = useState<"profile" | "learning">("profile");
  const [student, setStudent] = useState(initial.student);
  const [access, setAccess] = useState(initial.access);
  const [name, setName] = useState(initial.student.name);
  const [note, setNote] = useState(initial.student.note);
  const [copied, setCopied] = useState(false);
  const id = student.id;

  const link = `${window.location.origin}/s/${student.token}`;

  function both(s: Student) {
    setStudent(s);
    onStudent(s);
  }
  function bothAccess(a: Access) {
    setAccess(a);
    onAccess(a);
  }

  async function saveFields() {
    const upd = await api.patch<Student>(`/api/students/${id}`, {
      name: name.trim(),
      note,
      active: student.active,
    });
    both(upd);
  }

  async function toggleActive() {
    const upd = await api.patch<Student>(`/api/students/${id}`, {
      name: student.name,
      note: student.note,
      active: !student.active,
    });
    both(upd);
  }

  async function toggleCourse(courseID: number) {
    const has = access.courseIds.includes(courseID);
    bothAccess({
      ...access,
      courseIds: has ? access.courseIds.filter((x) => x !== courseID) : [...access.courseIds, courseID],
    });
    if (has) {
      await api.del(`/api/students/${id}/courses/${courseID}`);
    } else {
      await api.put(`/api/students/${id}/courses/${courseID}`);
    }
  }

  async function toggleLesson(lessonID: number) {
    const has = access.lessonIds.includes(lessonID);
    bothAccess({
      ...access,
      lessonIds: has ? access.lessonIds.filter((x) => x !== lessonID) : [...access.lessonIds, lessonID],
    });
    if (has) {
      await api.del(`/api/students/${id}/lessons/${lessonID}`);
    } else {
      await api.put(`/api/students/${id}/lessons/${lessonID}`);
    }
  }

  async function regenerate() {
    if (!window.confirm("Старая ссылка перестанет работать. Сгенерировать новую?")) return;
    const st = await api.post<Student>(`/api/students/${id}/token/regenerate`);
    both(st);
  }

  async function remove() {
    if (!window.confirm(`Удалить ученика «${student.name}» и весь его прогресс? Это нельзя отменить.`)) return;
    await api.del(`/api/students/${id}`);
    window.location.assign("/t/students");
  }

  const letter = student.name.trim().charAt(0).toUpperCase();

  return (
    <div className="space-y-6">
      <div>
        <Link to="/t/students" className="text-sm text-ink-soft hover:text-ink">
          ← Ученики
        </Link>

        {/* шапка ученика */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 select-none items-center justify-center rounded-full bg-brand-soft text-xl font-extrabold text-brand-strong">
              {letter}
            </span>
            <div className="min-w-0">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name.trim() && name.trim() !== student.name && saveFields()}
                className="w-full truncate rounded-lg border border-transparent bg-transparent px-1 text-2xl font-bold hover:border-hairline focus:border-brand focus:outline-none"
              />
              <p className="truncate px-1 text-sm text-ink-soft">{student.note || "без заметки"}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={toggleActive}
              className={`flex items-center gap-1.5 rounded-[10px] px-3 py-2 text-sm font-semibold ${
                student.active
                  ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  : "bg-brand text-white hover:bg-brand-strong"
              }`}
            >
              {student.active ? <Pause size={15} /> : <Play size={15} />}
              {student.active ? "Доступ открыт" : "Доступ закрыт"}
            </button>
            <Link
              to={`/t/messages?student=${student.id}`}
              className="flex items-center gap-1.5 rounded-[10px] border border-hairline bg-white px-3 py-2 text-sm font-semibold hover:border-brand"
            >
              <MessageCircle size={15} /> Чат
            </Link>
          </div>
        </div>

        {/* вкладки */}
        <div className="mt-4 flex gap-1 border-b border-hairline">
          {(
            [
              ["profile", "Профиль"],
              ["learning", "Обучение"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
                tab === key
                  ? "border-brand text-ink"
                  : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "profile" ? (
        <div className="space-y-6">
          <section className="rounded-card border border-hairline bg-white p-4">
            <h2 className="mb-3 font-semibold">Вход для ученика</h2>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-page px-3 py-2 text-sm">{link}</code>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-strong"
              >
                <ClipboardCopy size={14} />
                {copied ? "Скопировано ✓" : "Копировать"}
              </button>
              <button
                onClick={regenerate}
                className="rounded-lg border border-hairline px-3 py-2 text-sm hover:border-brand"
              >
                Новая ссылка
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-page px-3 py-2 text-sm">
              <span className="font-semibold text-ink-soft">Код входа:</span>
              <code className="font-mono font-bold tracking-widest">{student.entryCode || "—"}</code>
              {student.entryCode && (
                <button
                  onClick={() => navigator.clipboard.writeText(student.entryCode)}
                  className="ml-auto shrink-0 rounded-lg border border-hairline bg-white px-2.5 py-1 text-xs font-semibold hover:border-brand"
                >
                  Копировать код
                </button>
              )}
            </div>
          </section>

          <section className="rounded-card border border-hairline bg-white p-4">
            <h2 className="mb-1 font-semibold">Заметка об ученике</h2>
            <p className="mb-3 text-sm text-ink-soft">Видна только вам.</p>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== student.note && saveFields()}
              placeholder="Цели, уровень, что подтянуть…"
              className="w-full rounded-lg border border-hairline px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
          </section>

          {/* опасная зона — далеко от рабочих кнопок */}
          <section className="rounded-card border border-red-100 bg-red-50/40 p-4">
            <h2 className="font-semibold text-danger">Опасная зона</h2>
            <p className="mb-3 mt-1 text-sm text-ink-soft">
              Удаление ученика стирает его ответы и переписку. Отменить нельзя.
            </p>
            <button
              onClick={remove}
              className="flex items-center gap-1.5 rounded-[10px] border border-red-200 bg-white px-3 py-2 text-sm font-semibold text-danger hover:bg-red-50"
            >
              <Trash2 size={15} /> Удалить ученика
            </button>
          </section>
        </div>
      ) : (
        <LearningTab studentID={student.id} />
      )}
    </div>
  );
}

// LearningTab — вкладка «Обучение»: сводка + домашние задания со статусами
// + прогресс по курсам (как отчёт об обучении).
function LearningTab({ studentID }: { studentID: number }) {
  const [rows, setRows] = useState<LessonProgress[] | null>(null);

  useEffect(() => {
    api.get<LessonProgress[]>(`/api/progress/students/${studentID}`).then(setRows).catch(() => setRows([]));
  }, [studentID]);

  if (rows === null) {
    return <p className="text-ink-soft">Загружаем…</p>;
  }

  const hw = rows.filter((r) => r.isHomework);
  const byCourse = new Map<string, LessonProgress[]>();
  for (const r of rows) {
    if (r.isHomework) continue;
    byCourse.set(r.courseTitle, [...(byCourse.get(r.courseTitle) ?? []), r]);
  }
  const done = rows.filter((r) => r.total > 0 && r.done >= r.total).length;
  const pending = rows.filter((r) => r.pending > 0).length;

  async function resetHW(lessonID: number) {
    if (!window.confirm("Сбросить ответы ученика по этому уроку? Прежние ответы исчезнут.")) return;
    await api.del(`/api/students/${studentID}/answers/${lessonID}`);
    setRows((prev) =>
      prev ? prev.map((r) => (r.lessonId === lessonID ? { ...r, done: 0, ok: 0, pending: 0 } : r)) : prev,
    );
  }

  return (
    <div className="space-y-6">
      {/* сводка */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Домашние задания" value={hw.length} />
        <Stat label="Уроков курса" value={rows.length - hw.length} />
        <Stat label="Пройдено уроков" value={done} accent="ok" />
        <Stat label="На проверке" value={pending} accent="warn" />
      </div>

      {/* домашние задания */}
      <section className="rounded-card border border-hairline bg-white p-4">
        <h2 className="mb-3 font-semibold">Домашние задания</h2>
        {hw.length === 0 ? (
          <p className="text-sm text-ink-soft">
            Точечных заданий нет. Назначьте уроки во вкладке «Профиль» — здесь появятся статусы.
          </p>
        ) : (
          <ul className="divide-y divide-hairline/60">
            {hw.map((r) => (
              <HWRow key={r.lessonId} r={r} onReset={() => resetHW(r.lessonId)} studentID={studentID} />
            ))}
          </ul>
        )}
      </section>

      {/* курсы */}
      {[...byCourse.entries()].map(([course, list]) => {
        const total = list.length;
        const finished = list.filter((r) => r.total > 0 && r.done >= r.total).length;
        return (
          <section key={course} className="rounded-card border border-hairline bg-white p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-semibold">{course}</h2>
              <span className="text-sm font-semibold text-ink-soft">
                {finished} из {total} уроков
              </span>
            </div>
            <ul className="divide-y divide-hairline/60">
              {list.map((r) => (
                <HWRow key={r.lessonId} r={r} onReset={() => resetHW(r.lessonId)} studentID={studentID} />
              ))}
            </ul>
          </section>
        );
      })}

      {rows.length === 0 && (
        <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          Ученику пока ничего не выдано: ни курса, ни домашних заданий.
        </p>
      )}
    </div>
  );
}

// HWRow — строка урока/ДЗ со статусом; вся строка открывает комнату ДЗ.
function HWRow({ r, onReset, studentID }: { r: LessonProgress; onReset: () => void; studentID: number }) {
  const status = (() => {
    if (r.pending > 0) return { text: "На проверке", cls: "bg-amber-100 text-amber-700" };
    if (r.total > 0 && r.done >= r.total)
      return { text: "Пройдено", cls: "bg-emerald-100 text-emerald-700" };
    if (r.done > 0) return { text: "В процессе", cls: "bg-sky-100 text-sky-700" };
    return { text: "К выполнению", cls: "bg-page text-ink-soft" };
  })();
  return (
    <li className="group flex flex-wrap items-center gap-2 py-2.5">
      <Link
        to={`/t/students/${studentID}/lessons/${r.lessonId}`}
        className="min-w-0 flex-1 cursor-pointer rounded-lg px-1 py-0.5 hover:bg-brand-soft/30"
      >
        <p className="truncate text-sm font-semibold group-hover:text-brand-strong">{r.lessonTitle}</p>
        <p className="truncate text-xs text-ink-soft">
          {r.moduleTitle}
          {r.assignedAt && " · задано " + new Date(r.assignedAt).toLocaleDateString("ru-RU")}
          {r.total > 0 && ` · ${r.done}/${r.total} заданий`}
          {r.ok > 0 && ` · верно ${r.ok}`}
        </p>
      </Link>
      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${status.cls}`}>
        {status.text}
      </span>
      {r.done > 0 && (
        <button
          onClick={onReset}
          title="сбросить ответы (пересдача)"
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-ink-soft/70 opacity-0 transition group-hover:opacity-100 hover:bg-brand-soft/60 hover:text-ink"
        >
          сброс
        </button>
      )}
    </li>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: "ok" | "warn" }) {
  const color = accent === "ok" ? "text-emerald-600" : accent === "warn" ? "text-amber-600" : "text-ink";
  return (
    <div className="rounded-card border border-hairline bg-white p-4 text-center">
      <p className={`text-3xl font-extrabold ${color}`}>{value}</p>
      <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
    </div>
  );
}
