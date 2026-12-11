// Расписание: занятия учителя — предстоящие/прошедшие, создание и правка.
import { FormEvent, useEffect, useState } from "react";
import { CalendarDays, Link as LinkIcon, Plus, Trash2, X } from "lucide-react";
import { api } from "../../api";
import type { ScheduleSlot, Student } from "../../types";

export default function Schedule() {
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const [slots, setSlots] = useState<ScheduleSlot[] | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [editing, setEditing] = useState<ScheduleSlot | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<Student[]>("/api/students").then(setStudents).catch(() => {});
  }, []);

  useEffect(() => {
    setSlots(null);
    api
      .get<ScheduleSlot[]>(`/api/schedule?scope=${scope}`)
      .then(setSlots)
      .catch((e) => setError(e.message));
  }, [scope]);

  async function remove(slot: ScheduleSlot) {
    if (!window.confirm(`Удалить «${slot.title}»?`)) return;
    await api.del(`/api/schedule/${slot.id}`);
    setSlots((prev) => prev?.filter((s) => s.id !== slot.id) ?? null);
  }

  // группировка по дню
  const groups = new Map<string, ScheduleSlot[]>();
  (slots ?? []).forEach((s) => {
    const day = new Date(s.startsAt).toLocaleDateString("ru-RU", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    groups.set(day, [...(groups.get(day) ?? []), s]);
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Расписание</h1>
          <p className="mt-1 text-ink-soft">Занятия, время и ссылки — всё в одном месте.</p>
        </div>
        <button
          onClick={() => setCreating(true)}
          className="flex items-center gap-2 rounded-[10px] bg-brand px-4 py-2.5 font-bold text-white hover:bg-brand-strong"
        >
          <Plus size={16} /> Новое занятие
        </button>
      </header>

      <div className="flex gap-1 rounded-[10px] bg-white p-1 shadow-[0_1px_2px_rgba(16,35,38,0.05)]">
        {(
          [
            ["upcoming", "Предстоящие"],
            ["past", "Прошедшие"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setScope(id)}
            className={`flex-1 rounded-[8px] px-4 py-2 font-semibold ${
              scope === id ? "bg-brand text-white" : "text-ink-soft hover:bg-brand-soft/60"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {slots === null ? (
        <p className="text-ink-soft">{error || "Загружаем…"}</p>
      ) : slots.length === 0 ? (
        <div className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          {scope === "upcoming"
            ? "Предстоящих занятий нет. Запланируйте первое — оно появится в «Кабинете» на нужный день."
            : "Прошедших занятий нет."}
        </div>
      ) : (
        <div className="space-y-6">
          {[...groups.entries()].map(([day, daySlots]) => (
            <section key={day}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-ink-soft">
                <CalendarDays size={15} /> {day}
              </h2>
              <div className="space-y-2">
                {daySlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="flex flex-wrap items-center gap-3 rounded-card border border-hairline bg-white px-5 py-4"
                  >
                    <span className="w-14 text-lg font-bold tabular-nums">
                      {new Date(slot.startsAt).toLocaleTimeString("ru-RU", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <button
                      onClick={() => setEditing(slot)}
                      className="min-w-0 flex-1 text-left"
                      title="редактировать"
                    >
                      <span className="block truncate font-semibold hover:text-brand-strong">
                        {slot.title}
                      </span>
                      <span className="text-sm text-ink-soft">
                        {slot.minutes} мин{slot.student ? ` · ${slot.student}` : ""}
                        {slot.note ? ` · ${slot.note}` : ""}
                      </span>
                    </button>
                    {slot.linkUrl && (
                      <a
                        href={slot.linkUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 rounded-[10px] border border-hairline px-3 py-1.5 text-sm font-semibold hover:border-brand"
                      >
                        <LinkIcon size={14} /> Ссылка
                      </a>
                    )}
                    <button
                      onClick={() => remove(slot)}
                      title="удалить"
                      className="rounded-[10px] p-1.5 text-ink-soft/60 hover:bg-red-50 hover:text-danger"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {(creating || editing) && (
        <SlotDialog
          students={students}
          slot={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={(saved) => {
            setCreating(false);
            setEditing(null);
            setSlots((prev) =>
              scope === "upcoming"
                ? [...(prev ?? []), saved].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
                : prev,
            );
            // при правке прошлое могло стать предстоящим и наоборот — перезагрузим
            if (editing) {
              api.get<ScheduleSlot[]>(`/api/schedule?scope=${scope}`).then(setSlots);
            }
          }}
        />
      )}
    </div>
  );
}

// SlotDialog — создание/правка занятия.
function SlotDialog({
  students,
  slot,
  onClose,
  onSaved,
}: {
  students: Student[];
  slot: ScheduleSlot | null;
  onClose: () => void;
  onSaved: (s: ScheduleSlot) => void;
}) {
  const toLocalInput = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const defaultStart = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(12, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T12:00`;
  };

  const [title, setTitle] = useState(slot?.title ?? "");
  const [startsAt, setStartsAt] = useState(slot ? toLocalInput(slot.startsAt) : defaultStart());
  const [minutes, setMinutes] = useState(String(slot?.minutes ?? 60));
  const [studentId, setStudentId] = useState(slot?.studentId ? String(slot.studentId) : "");
  const [linkUrl, setLinkUrl] = useState(slot?.linkUrl ?? "");
  const [note, setNote] = useState(slot?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const inputCls =
    "w-full rounded-[10px] border border-hairline bg-white px-3 py-2 focus:border-brand focus:outline-none";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      title,
      startsAt: new Date(startsAt).toISOString(),
      minutes: Number(minutes),
      studentId: studentId ? Number(studentId) : null,
      linkUrl,
      note,
    };
    try {
      const saved = slot
        ? await api.patch<ScheduleSlot>(`/api/schedule/${slot.id}`, body)
        : await api.post<ScheduleSlot>("/api/schedule", body);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "не получилось");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        className="w-full max-w-lg space-y-4 rounded-card bg-white p-6 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{slot ? "Редактировать занятие" : "Новое занятие"}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] p-1.5 text-ink-soft hover:bg-brand-soft/60 hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">Название</span>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Урок с Машей, Present Perfect"
            className={inputCls}
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">Дата и время</span>
            <input
              required
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">Длительность, мин</span>
            <select value={minutes} onChange={(e) => setMinutes(e.target.value)} className={inputCls}>
              {["30", "45", "60", "90", "120"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">Ученик (необязательно)</span>
          <select value={studentId} onChange={(e) => setStudentId(e.target.value)} className={inputCls}>
            <option value="">— без ученика —</option>
            {students.map((st) => (
              <option key={st.id} value={st.id}>
                {st.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">
            Ссылка на встречу (Zoom/Meet)
          </span>
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://meet.google.com/…"
            className={inputCls}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">Заметка</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
        </label>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-brand-soft/60"
          >
            Отмена
          </button>
          <button
            disabled={busy}
            className="rounded-[10px] bg-brand px-5 py-2 font-bold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            {busy ? "Сохраняем…" : "Сохранить"}
          </button>
        </div>
      </form>
    </div>
  );
}
