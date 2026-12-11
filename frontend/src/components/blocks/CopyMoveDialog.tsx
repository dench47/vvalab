// Окно «Копировать/переместить упражнения» с каскадом: материал → раздел → урок → раздел урока.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { api } from "../../api";

type Course = { id: number; title: string; coverUrl?: string };
type Tree = { modules: { id: number; title: string; lessons: { id: number; title: string }[] }[] };
type BlockRow = { id: number; type: string; workbook?: boolean; payload?: { body?: string } };

export default function CopyMoveDialog({
  mode,
  count,
  onClose,
  onPick,
}: {
  mode: "copy" | "move";
  count: number;
  onClose: () => void;
  onPick: (sel: { lessonId: number; afterBlockId: number; workbook: boolean }) => Promise<void>;
}) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState<number | null>(null);
  const [tree, setTree] = useState<Tree | null>(null);
  const [moduleId, setModuleId] = useState<number | null>(null);
  const [lessonId, setLessonId] = useState<number | null>(null);
  const [sections, setSections] = useState<{ title: string; after: number; workbook: boolean }[]>([]);
  const [section, setSection] = useState<{ title: string; after: number; workbook: boolean } | null>(null);
  const [open, setOpen] = useState<"course" | "module" | "lesson" | "section" | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    api.get<Course[]>("/api/courses").then(setCourses).catch(() => setCourses([]));
  }, []);

  useEffect(() => {
    if (!courseId) return;
    api.get<Tree>(`/api/courses/${courseId}`).then(setTree).catch(() => setTree(null));
  }, [courseId]);

  useEffect(() => {
    if (!lessonId) {
      setSections([]);
      setSection(null);
      return;
    }
    api.get<BlockRow[]>(`/api/lessons/${lessonId}/blocks`)
      .then((rows) => {
        const list = rows ?? [];
        const out: { title: string; after: number; workbook: boolean }[] = [];
        let current: { title: string; after: number } | null = null;
        let seenMarker = false;
        for (const b of list) {
          if (b.workbook) continue; // упражнения для ДЗ — отдельный раздел
          const body = String(b.payload?.body ?? "");
          const isMarker = b.type === "text" && /^—\s*.+\s*—$/.test(body.trim());
          if (isMarker) {
            if (current) out.push({ ...current, workbook: false });
            current = { title: body.trim().replace(/^—\s*|\s*—$/g, ""), after: b.id };
            seenMarker = true;
          } else if (current) {
            current.after = b.id;
          } else if (!seenMarker) {
            // виртуальная первая секция — пока в ней нет маркера
            current = { title: "Секция 1", after: b.id };
          }
        }
        if (current) out.push({ ...current, workbook: false });
        if (out.length === 0) out.push({ title: "Секция 1", after: 0, workbook: false });
        out.push({ title: "Домашка", after: 0, workbook: true });
        setSections(out);
        setSection(null);
      })
      .catch(() => setSections([{ title: "Домашка", after: 0, workbook: true }]));
  }, [lessonId]);

  const modules = tree?.modules ?? [];
  const lessons = useMemo(() => modules.find((m) => m.id === moduleId)?.lessons ?? [], [modules, moduleId]);
  const course = courses.find((c) => c.id === courseId);
  const module = modules.find((m) => m.id === moduleId);
  const lesson = lessons.find((l) => l.id === lessonId);
  const ready = !!(courseId && moduleId && lessonId && section);

  const chip = "flex h-[50px] w-full items-center gap-2 rounded-[10px] border border-hairline bg-white px-3 text-left text-[15px]";

  function Field({
    label,
    value,
    placeholder,
    onOpen,
    openKey,
    icon,
    children,
  }: {
    label: string;
    value: string;
    placeholder: string;
    onOpen: () => void;
    openKey: "course" | "module" | "lesson" | "section";
    icon?: React.ReactNode;
    children: React.ReactNode;
  }) {
    return (
      <div className="mt-4">
        <p className="mb-1.5 text-[15px] font-semibold text-[#6b7280]">{label}</p>
        <div className="relative">
          <button onClick={onOpen} className={`${chip} ${open === openKey ? "border-[#22b7e8] ring-2 ring-[#22b7e8]/20" : ""}`}>
            {icon && <span className="grid h-6 w-6 shrink-0 place-items-center overflow-hidden rounded-[4px]">{icon}</span>}
            <span className={`min-w-0 flex-1 truncate ${value ? "text-ink" : "text-ink-soft"}`}>{value || placeholder}</span>
            <ChevronDown size={18} className={`shrink-0 text-ink-soft transition-transform ${open === openKey ? "rotate-180" : ""}`} />
          </button>
          {open === openKey && (
            <>
              <span className="fixed inset-0 z-10" onClick={() => setOpen(null)} />
              <div
                className={`absolute left-0 right-0 z-20 max-h-[240px] overflow-y-auto rounded-[10px] border border-hairline bg-white p-2 shadow-2xl ${
                  openKey === "section" ? "bottom-[58px]" : "top-[56px]"
                }`}
              >
                {children}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  function SearchBox() {
    return (
      <label className="mb-1 flex items-center gap-2 rounded-[8px] border border-[#22b7e8] px-2.5 py-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск"
          className="w-full bg-transparent text-sm outline-none placeholder:text-ink-soft/70"
          autoFocus
        />
      </label>
    );
  }

  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-black/35 px-4" ref={boxRef}>
      <div className="w-full max-w-[560px] rounded-[22px] bg-white shadow-2xl">
        <div className="relative px-8 pb-6 pt-6">
          <button onClick={onClose} className="absolute right-5 top-5 text-ink-soft/70 hover:text-ink" title="Закрыть">
            <X size={22} />
          </button>
          <div className="text-center text-[46px] leading-none">📄</div>
          <h2 className="mt-2 text-center text-[26px] font-black leading-tight">
            {mode === "move" ? "Переместить" : "Копировать"} упражнения ({count})
          </h2>
          <div className="mt-4 border-b border-hairline">
            <span className="-mb-px inline-block border-b-2 border-[#22b7e8] px-1 pb-2.5 text-[15px] font-semibold">В материал</span>
          </div>

          <Field
            label="Материал"
            icon={
              course ? (
                course.coverUrl ? (
                  <img src={course.coverUrl} alt="" className="h-6 w-6 rounded-[4px] object-cover" />
                ) : (
                  <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#1e2a5a] text-[11px] font-bold text-white">
                    {course.title.slice(0, 1).toUpperCase()}
                  </span>
                )
              ) : undefined
            }
            value={course?.title ?? ""} placeholder="Выберите материал" onOpen={() => { setOpen(open === "course" ? null : "course"); setQuery(""); }} openKey="course">
            <SearchBox />
            <div className="max-h-[180px] overflow-y-auto">
              {courses
                .filter((c) => !query || c.title.toLowerCase().includes(query.toLowerCase()))
                .map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setCourseId(c.id);
                      setModuleId(null);
                      setLessonId(null);
                      setSection(null);
                      setOpen(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-[15px] hover:bg-[#f3f5f9]"
                  >
                    {c.coverUrl ? (
                      <img src={c.coverUrl} alt="" className="h-6 w-6 rounded-[4px] object-cover" />
                    ) : (
                      <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-page text-[10px]">▣</span>
                    )}
                    <span className="truncate">{c.title}</span>
                  </button>
                ))}
            </div>
          </Field>

          <Field
            label="Раздел"
            icon={
              module ? (
                <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#e8f6fd] text-[11px] font-bold text-[#22b7e8]">
                  {module.title.slice(0, 1).toUpperCase()}
                </span>
              ) : undefined
            }
            value={module?.title ?? ""} placeholder="Выбрать раздел" onOpen={() => courseId && setOpen(open === "module" ? null : "module")} openKey="module">
            <div className="max-h-[180px] overflow-y-auto">
              {modules.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setModuleId(m.id);
                    setLessonId(null);
                    setSection(null);
                    setOpen(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-[15px] hover:bg-[#f3f5f9]"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#e8f6fd] text-[11px] font-bold text-[#22b7e8]">
                    {m.title.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="truncate">{m.title}</span>
                </button>
              ))}
              {modules.length === 0 && <p className="px-2 py-3 text-sm text-ink-soft">Сначала выберите материал</p>}
            </div>
          </Field>

          <Field
            label="Урок"
            icon={
              lesson ? (
                <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#eaf7e2] text-[11px] font-bold text-[#4caf50]">
                  {lesson.title.slice(0, 1).toUpperCase()}
                </span>
              ) : undefined
            }
            value={lesson?.title ?? ""} placeholder="Выберите урок" onOpen={() => moduleId && setOpen(open === "lesson" ? null : "lesson")} openKey="lesson">
            <div className="max-h-[180px] overflow-y-auto">
              {lessons.map((l) => (
                <button
                  key={l.id}
                  onClick={() => {
                    setLessonId(l.id);
                    setOpen(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-[15px] hover:bg-[#f3f5f9]"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#eaf7e2] text-[11px] font-bold text-[#4caf50]">
                    {l.title.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="truncate">{l.title}</span>
                </button>
              ))}
              {lessons.length === 0 && <p className="px-2 py-3 text-sm text-ink-soft">Сначала выберите раздел</p>}
            </div>
          </Field>

          <Field
            label="Раздел урока"
            icon={
              section ? (
                <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#efe9ff] text-[11px] font-bold text-[#7c5cff]">
                  {section.title.slice(0, 1).toUpperCase()}
                </span>
              ) : undefined
            }
            value={section?.title ?? ""} placeholder="Раздел урока" onOpen={() => lessonId && setOpen(open === "section" ? null : "section")} openKey="section">
            <div className="max-h-[170px] overflow-y-auto">
              {sections
                .filter((s) => !s.workbook)
                .map((s) => (
                  <button
                    key={s.title + s.after}
                    onClick={() => {
                      setSection(s);
                      setOpen(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-[15px] hover:bg-[#f3f5f9]"
                  >
                    <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#efe9ff] text-[11px] font-bold text-[#7c5cff]">
                      {s.title.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate">{s.title}</span>
                  </button>
                ))}
            </div>
            <div className="mt-1 border-t border-hairline pt-1">
              {sections
                .filter((s) => s.workbook)
                .map((s) => (
                  <button
                    key="homework"
                    onClick={() => {
                      setSection(s);
                      setOpen(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2 py-2 text-left text-[15px] hover:bg-[#f3f5f9]"
                  >
                    <span className="grid h-6 w-6 place-items-center rounded-[4px] bg-[#efe9ff] text-[11px] font-bold text-[#7c5cff]">Д</span>
                    <span className="truncate">{s.title}</span>
                  </button>
                ))}
            </div>
          </Field>

          {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

          <div className="mt-6 flex justify-end gap-2">
            <button onClick={onClose} className="rounded-[10px] bg-[#f3f5f9] px-6 py-3 text-[15px] font-bold text-ink hover:bg-hairline">
              Отмена
            </button>
            <button
              disabled={!ready || busy}
              onClick={async () => {
                if (!lessonId || !section) return;
                setBusy(true);
                setError("");
                try {
                  await onPick({ lessonId, afterBlockId: section.after, workbook: section.workbook });
                } catch (e) {
                  setError(e instanceof Error ? e.message : "не получилось");
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded-[10px] bg-[#22b7e8] px-6 py-3 text-[15px] font-bold text-white hover:bg-[#199cc7] disabled:opacity-50"
            >
              {mode === "move" ? "Переместить" : "Копировать"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
