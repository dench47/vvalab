// Окно «Добавить ученика»: 👋, три вкладки, поиск и список с галочками.
import { useEffect, useMemo, useState } from "react";
import { IdCard, Mail, Search, X } from "lucide-react";
import { api } from "../../api";

type Student = { id: number; name: string; email?: string };
type Tab = "link" | "manual" | "existing";

const AVATAR_COLORS = [
  "bg-[#ffe1d6] text-[#c2410c]",
  "bg-[#ffe8d1] text-[#b45309]",
  "bg-[#d9f4ff] text-[#0e7490]",
  "bg-[#fdecc8] text-[#a16207]",
  "bg-[#ffe0e0] text-[#b91c1c]",
];

export default function AddStudentDialog({
  classId,
  onClose,
  onAdded,
}: {
  classId: number;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [tab, setTab] = useState<Tab>("existing");
  const [list, setList] = useState<Student[]>([]);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [invite, setInvite] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [created, setCreated] = useState<{ login: string; password: string } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Student[]>("/api/students").then(setList).catch(() => setList([]));
    api.get<{ url: string }>(`/api/classes/${classId}/invite`).then((r) => setInvite(r.url)).catch(() => setInvite(""));
  }, [classId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((s) => !q || s.name.toLowerCase().includes(q) || (s.email ?? "").toLowerCase().includes(q));
  }, [list, query]);

  async function addExisting() {
    if (!picked.length) return;
    setBusy(true);
    setNote("");
    try {
      await api.post(`/api/classes/${classId}/students`, { studentIds: picked });
      onAdded();
      onClose();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "не удалось добавить");
    } finally {
      setBusy(false);
    }
  }

  async function createManual() {
    if (!name.trim()) {
      setNote("Укажите имя ученика");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const res = await api.post<{ student: Student; password: string; mailed: boolean }>("/api/students", {
        name: name.trim(),
        email: email.trim(),
      });
      await api.post(`/api/classes/${classId}/students`, { studentIds: [res.student.id] });
      setCreated({ login: res.student.email || res.student.name, password: res.password });
      setNote(res.mailed ? "Письмо с данными отправлено ученику" : "Почта не настроена — передайте данные вручную");
      onAdded();
    } catch (e) {
      setNote(e instanceof Error ? e.message : "не удалось создать ученика");
    } finally {
      setBusy(false);
    }
  }

  const tabClass = (on: boolean) =>
    `flex-1 rounded-[10px] px-4 py-2.5 text-[15px] font-semibold transition ${
      on ? "bg-white text-ink shadow-sm" : "text-ink-soft hover:text-ink"
    }`;

  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-black/35 px-4">
      <div className="w-full max-w-[700px] overflow-hidden rounded-[22px] bg-white shadow-2xl">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#22b7e8] via-[#ff7ab8] to-[#ffb75e]" />
        <div className="relative px-8 pb-6 pt-5">
          <button onClick={onClose} className="absolute right-4 top-4 rounded-full p-1.5 text-ink-soft/70 hover:bg-page" title="Закрыть">
            <X size={20} />
          </button>
          <div className="text-center text-[42px] leading-none">👋</div>
          <h2 className="mt-2 text-center text-[26px] font-black">Добавить ученика</h2>

          <div className="mt-5 flex gap-1 rounded-[12px] bg-[#f3f4f8] p-1">
            <button className={tabClass(tab === "link")} onClick={() => setTab("link")}>
              По ссылке
            </button>
            <button className={tabClass(tab === "manual")} onClick={() => setTab("manual")}>
              Вручную
            </button>
            <button className={tabClass(tab === "existing")} onClick={() => setTab("existing")}>
              Существующего
            </button>
          </div>

          {tab === "link" && (
            <div className="mt-4">
              <p className="text-sm text-ink-soft">Отправьте ученику ссылку — он войдёт в класс сам.</p>
              <div className="mt-3 flex items-center gap-2">
                <input
                  readOnly
                  value={invite || "…"}
                  className="min-w-0 flex-1 rounded-[10px] border border-hairline bg-white px-3 py-2.5 text-sm"
                />
                <button
                  onClick={() => invite && navigator.clipboard?.writeText(invite).then(() => setNote("Ссылка скопирована")).catch(() => {})}
                  className="rounded-[10px] bg-[#22b7e8] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#199cc7]"
                >
                  Копировать
                </button>
              </div>
            </div>
          )}

          {tab === "manual" && (
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Имя</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Как зовут ученика"
                  className="w-full rounded-[10px] border border-hairline px-3 py-2.5 text-sm focus:border-brand focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">Почта</span>
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ученик@почта.ru"
                  className="w-full rounded-[10px] border border-hairline px-3 py-2.5 text-sm focus:border-brand focus:outline-none"
                />
              </label>
              <button
                onClick={createManual}
                disabled={busy}
                className="w-full rounded-[10px] bg-[#22b7e8] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#199cc7] disabled:opacity-50"
              >
                Создать и добавить в класс
              </button>
              {created && (
                <p className="rounded-[10px] bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                  Логин: <b>{created.login}</b> · пароль: <b>{created.password}</b>
                </p>
              )}
            </div>
          )}

          {tab === "existing" && (
            <div className="mt-4">
              <label className="flex items-center gap-2 rounded-[10px] border border-hairline px-3 py-2.5">
                <Search size={17} className="text-ink-soft/70" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Поиск учеников"
                  className="w-full bg-transparent text-sm outline-none placeholder:text-ink-soft/70"
                />
              </label>
              <div className="mt-2 max-h-[330px] divide-y divide-hairline overflow-y-auto">
                {filtered.map((s, i) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-3 py-3">
                    <span
                      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full text-[15px] font-bold ${
                        AVATAR_COLORS[i % AVATAR_COLORS.length]
                      }`}
                    >
                      {(s.name.trim()[0] || "У").toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{s.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-3 text-[13px] text-ink-soft">
                        <span className="inline-flex items-center gap-1">
                          <IdCard size={13} /> {s.id}
                        </span>
                        {s.email && (
                          <span className="inline-flex min-w-0 items-center gap-1">
                            <Mail size={13} /> <span className="truncate">{s.email}</span>
                          </span>
                        )}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      checked={picked.includes(s.id)}
                      onChange={() =>
                        setPicked((prev) => (prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]))
                      }
                      className="h-5 w-5 shrink-0 rounded-[4px] border-hairline"
                    />
                  </label>
                ))}
                {filtered.length === 0 && (
                  <p className="py-8 text-center text-sm text-ink-soft">Никого не нашли — создайте ученика вручную.</p>
                )}
              </div>
            </div>
          )}

          {note && <p className="mt-3 text-sm font-semibold text-ink-soft">{note}</p>}

          {tab === "existing" && (
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={onClose} className="rounded-[10px] bg-[#f3f4f8] px-5 py-2.5 text-sm font-bold text-ink hover:bg-hairline">
                Отмена
              </button>
              <button
                onClick={addExisting}
                disabled={busy || picked.length === 0}
                className="rounded-[10px] bg-[#22b7e8] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#199cc7] disabled:opacity-50"
              >
                Добавить
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
