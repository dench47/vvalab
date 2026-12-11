// Классы учителя: карточки — без кодов доступа, с типом класса.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowRight, Plus, Search, Users } from "lucide-react";
import { api } from "../../api";
import type { Class, ClassHomework } from "../../types";

type Kind = "individual" | "group" | "marathon";

const KIND_LABEL: Record<Kind, string> = {
  individual: "Индивидуальные уроки",
  group: "Групповые",
  marathon: "Марафоны",
};

const KIND_COLOR: Record<Kind, string> = {
  individual: "bg-emerald-100 text-emerald-800",
  group: "bg-sky-100 text-sky-800",
  marathon: "bg-violet-100 text-violet-800",
};

const AVATAR_BG = ["bg-[#fde2dd]", "bg-[#dff0ff]", "bg-[#e6f7e8]", "bg-[#f3e8ff]", "bg-[#fff3d6]"];

export default function Classes() {
  const nav = useNavigate();
  const [classes, setClasses] = useState<Class[]>([]);
  const [homework, setHomework] = useState<Record<number, ClassHomework[]>>({});
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("individual");
  const [filter, setFilter] = useState<"all" | Kind>("all");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const list = await api.get<Class[]>("/api/classes");
    setClasses(list);
    const pairs = await Promise.all(
      list.map(async (c) => {
        try {
          return [c.id, await api.get<ClassHomework[]>(`/api/classes/${c.id}/homework`)] as const;
        } catch {
          return [c.id, []] as const;
        }
      }),
    );
    setHomework(Object.fromEntries(pairs));
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await api.post<Class>("/api/classes", { name: name.trim(), kind });
      setName("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать класс");
    } finally {
      setBusy(false);
    }
  }

  const pending = useMemo(() => {
    let n = 0;
    let first: Class | null = null;
    let firstHwId = 0;
    for (const c of classes) {
      const submitted = (homework[c.id] ?? []).filter((h) => h.status === "submitted");
      if (submitted.length) {
        n += submitted.length;
        if (!first) {
          first = c;
          firstHwId = submitted[0].id;
        }
      }
    }
    return { n, first, firstHwId };
  }, [classes, homework]);

  const shown = classes.filter((c) => {
    if (filter !== "all" && c.kind !== filter) return false;
    if (search.trim() && !c.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight">Классы</h1>

      {pending.n > 0 && pending.first && (
        <Link
          to={pending.firstHwId ? `/t/classes/${pending.first.id}/homework/${pending.firstHwId}` : `/t/classes/${pending.first.id}`}
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 transition hover:bg-amber-100"
        >
          <span className="inline-flex items-center gap-2 font-semibold">
            <AlertTriangle size={17} /> Есть непроверенные домашние задания
          </span>
          <span className="inline-flex items-center gap-1 text-sm font-semibold">
            Подробнее <ArrowRight size={15} />
          </span>
        </Link>
      )}

      <form onSubmit={create} className="mt-4 flex flex-wrap items-center gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
          className="rounded-card border border-hairline bg-white px-3 py-2 text-sm"
        >
          <option value="individual">Индивидуальный</option>
          <option value="group">Групповой</option>
          <option value="marathon">Марафон</option>
        </select>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Название класса"
          className="min-w-0 flex-1 rounded-card border border-hairline bg-white px-3 py-2 text-sm outline-none focus:border-brand sm:max-w-xs"
        />
        <button
          disabled={busy || !name.trim()}
          className="inline-flex items-center gap-1.5 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
        >
          <Plus size={16} /> Создать класс
        </button>
      </form>

      {error && <p className="mt-3 rounded-card bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="relative mt-5">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск классов"
          className="w-full rounded-card border border-hairline bg-white py-2.5 pl-9 pr-3 text-sm outline-none focus:border-brand"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {([
          ["all", "Все"],
          ["individual", "Индивидуальные"],
          ["group", "Групповые"],
          ["marathon", "Марафоны"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            onClick={() => setFilter(value)}
            className={`rounded-full px-3 py-1.5 font-semibold ${
              filter === value ? "bg-ink text-white" : "bg-white text-ink-soft hover:bg-page"
            }`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-ink-soft">Количество классов: {shown.length}</span>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((c, i) => {
          const hw = (homework[c.id] ?? []).filter((h) => h.status === "submitted").length;
          return (
            <Link
              key={c.id}
              to={`/t/classes/${c.id}`}
              className="group overflow-hidden rounded-card border border-hairline bg-white transition hover:border-brand hover:shadow-sm"
            >
              <div className={`flex h-28 items-center justify-center ${AVATAR_BG[i % AVATAR_BG.length]}`}>
                <span className="text-4xl font-black text-ink/50">{c.name.trim()[0]?.toUpperCase() || "К"}</span>
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="truncate font-semibold">{c.name}</h2>
                  {hw > 0 && (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                      ДЗ: {hw}
                    </span>
                  )}
                </div>
                <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${KIND_COLOR[c.kind]}`}>
                  {KIND_LABEL[c.kind]}
                </span>
                <p className="mt-2 truncate text-sm text-ink-soft">{c.pinnedLessonTitle || "Урок ещё не закреплён"}</p>
                <div className="mt-2 flex items-center justify-between text-xs text-ink-soft">
                  <span className="inline-flex items-center gap-1"><Users size={13} /> {c.studentsCount} учеников</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-brand-strong">
                    Карточка класса <ArrowRight size={13} />
                  </span>
                </div>
                {(
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      nav(`/t/classes/${c.id}/room`);
                    }}
                    className="mt-3 w-full rounded-[10px] bg-brand px-3 py-2 text-xs font-bold text-white hover:bg-brand-strong"
                  >
                    Войти в комнату
                  </button>
                )}
              </div>
            </Link>
          );
        })}
      </div>

      {shown.length === 0 && (
        <div className="mt-5 rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          Классов пока нет. Создай первый класс.
        </div>
      )}
    </div>
  );
}
