// Список курсов плитками: монограмма, поиск,
// меню «⋯», создание вручную или генерацией с ИИ.
import { FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Folder, FolderPlus, Image as ImageIcon, MoreHorizontal, Pencil, Plus, Search, Sparkles, Trash2, Undo2 } from "lucide-react";
import { api } from "../../api";
import type { Course } from "../../types";

type CourseFolder = { id: number; name: string; coverUrl?: string; courseIds: number[] };

export default function Courses() {
  const nav = useNavigate();
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [folders, setFolders] = useState<CourseFolder[]>([]);
  const [openFolder, setOpenFolder] = useState<number | null>(null);
  const [dragCourse, setDragCourse] = useState<number | null>(null);
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [folderName, setFolderName] = useState("");
  const [renameFolderId, setRenameFolderId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [aiOpen, setAiOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const loadCourses = () => api.get<Course[]>("/api/courses").then(setCourses).catch((e) => setError(e.message));
  const loadFolders = () => api.get<CourseFolder[]>("/api/course-folders").then(setFolders).catch(() => setFolders([]));

  useEffect(() => {
    loadCourses();
    loadFolders();
  }, []);

 // материал создаётся сразу с «Разделом 1»
  // и пустым «Уроком 1», и мы попадаем прямо в урок
  async function add(title: string, description: string, sections: boolean) {
    const c = await api.post<Course>("/api/courses", { title, description });
    let lessonId = 0;
    if (sections) {
      const m = await api.post<{ id: number }>(`/api/courses/${c.id}/modules`, { title: "Раздел 1", parentId: 0 });
      const l = await api.post<{ id: number }>(`/api/courses/modules/${m.id}/lessons`, { title: "Урок 1" });
      lessonId = l.id;
    }
    setCreateOpen(false);
    if (lessonId) nav(`/t/lessons/${lessonId}`);
    else nav(`/t/courses/${c.id}`);
  }

  async function rename(course: Course, title: string) {
    const updated = await api.patch<Course>(`/api/courses/${course.id}`, {
      title,
      description: course.description,
      coverUrl: course.coverUrl ?? "",
    });
    setCourses((prev) => prev?.map((c) => (c.id === course.id ? updated : c)) ?? null);
  }

  async function remove(course: Course) {
    if (!window.confirm(`Удалить курс «${course.title}» со всеми разделами и уроками?`)) return;
    await api.del(`/api/courses/${course.id}`);
    setCourses((prev) => prev?.filter((c) => c.id !== course.id) ?? null);
  }

  // ── папки ────────────────────────────────────────────────────────────────
  const courseFolderId = (c: Course) => (c as { folderId?: number | null }).folderId ?? null;
  const foldersOf = () => folders;
  const openFolderObj = openFolder !== null ? folders.find((f) => f.id === openFolder) ?? null : null;

  async function createFolderWithIds(ids: number[], name = "Папка") {
    const f = await api.post<CourseFolder>("/api/course-folders", { name });
    if (ids.length) await api.post(`/api/course-folders/${f.id}/courses`, { courseIds: ids });
    await Promise.all([loadCourses(), loadFolders()]);
    setOpenFolder(f.id);
  }

  async function addCourseToFolder(folderId: number, courseId: number) {
    await api.post(`/api/course-folders/${folderId}/courses`, { courseIds: [courseId] });
    await Promise.all([loadCourses(), loadFolders()]);
  }

  async function takeOutOfFolder(courseId: number) {
    await api.put(`/api/courses/${courseId}/folder`, { folderId: null });
    await Promise.all([loadCourses(), loadFolders()]);
  }

  async function renameFolder(id: number, name: string) {
    const clean = name.trim();
    setRenameFolderId(null);
    if (!clean) return;
    await api.patch(`/api/course-folders/${id}`, { name: clean });
    await loadFolders();
  }

  // обложка папки: картинка загружается как медиа и сохраняется в папке
  async function uploadFolderCover(id: number, file: File) {
    const form = new FormData();
    form.append("file", file, file.name);
    const m = await api.upload<{ url: string }>("/api/media", form);
    await api.patch(`/api/course-folders/${id}`, { coverUrl: m.url });
    await loadFolders();
  }

  async function removeFolderCover(id: number) {
    await api.patch(`/api/course-folders/${id}`, { coverUrl: "" });
    await loadFolders();
  }

  async function removeFolder(id: number) {
    if (!window.confirm("Удалить папку? Курсы останутся и вернутся в общий список.")) return;
    await api.del(`/api/course-folders/${id}`);
    if (openFolder === id) setOpenFolder(null);
    await Promise.all([loadCourses(), loadFolders()]);
  }

  async function createEmptyFolder() {
    const name = window.prompt("Название папки", "Папка");
    if (name === null) return;
    await createFolderWithIds([], name.trim() || "Папка");
  }

  function dropOnCourse(targetId: number) {
    const from = dragCourse;
    setDragCourse(null);
    setHoverTarget(null);
    if (!from || from === targetId) return;
    const target = courses?.find((c) => c.id === targetId);
    const targetFolder = target ? courseFolderId(target) : null;
    if (targetFolder) {
      // кинули на курс внутри папки — кладём в ту же папку
      addCourseToFolder(targetFolder, from);
      return;
    }
    createFolderWithIds([from, targetId]);
  }

  function dropOnFolder(folderId: number) {
    const from = dragCourse;
    setDragCourse(null);
    setHoverTarget(null);
    if (from) addCourseToFolder(folderId, from);
  }

  // move — «Вверх/Вниз» в меню плитки: меняем местами и сохраняем порядок.
  async function move(course: Course, dir: -1 | 1) {
    if (!courses) return;
    const i = courses.findIndex((c) => c.id === course.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= courses.length) return;
    const next = [...courses];
    [next[i], next[j]] = [next[j], next[i]];
    setCourses(next);
    await api.put("/api/courses/order", { ids: next.map((c) => c.id) });
  }

  if (courses === null) {
    return <p className="text-ink-soft">{error || "Загружаем…"}</p>;
  }

  const q = query.trim().toLowerCase();
  const inOpenFolder = (c: Course) => openFolder !== null && courseFolderId(c) === openFolder;
  const base = openFolder === null ? courses.filter((c) => !courseFolderId(c)) : courses.filter(inOpenFolder);
  const filtered = q ? base.filter((c) => (c.title + " " + (c.description ?? "")).toLowerCase().includes(q)) : base;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold tracking-tight">Курсы</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setAiOpen(true)}
            title="сгенерировать курс с ИИ"
            className="flex items-center gap-1.5 rounded-[12px] border border-brand/50 bg-white px-4 py-2 text-sm font-semibold text-brand-strong hover:bg-brand-soft/60"
          >
            <Sparkles size={16} /> С ИИ
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className="flex items-center gap-1.5 rounded-[12px] bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-strong"
          >
            <Plus size={16} /> Создать курс
          </button>
        </div>
      </div>

      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft/70" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск по курсам"
          className="w-full rounded-[12px] border border-hairline bg-white py-2.5 pl-9 pr-3 text-sm focus:border-brand focus:outline-none"
        />
      </div>

      {openFolderObj && (
        <div className="flex flex-wrap items-center gap-2 rounded-[14px] bg-page px-4 py-2.5">
          <button onClick={() => setOpenFolder(null)} className="text-sm font-semibold text-ink-soft hover:text-ink">
            ← Все курсы
          </button>
          <span className="text-ink-soft">/</span>
          {renameFolderId === openFolderObj.id ? (
            <input
              autoFocus
              defaultValue={openFolderObj.name}
              onBlur={(e) => renameFolder(openFolderObj.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") renameFolder(openFolderObj.id, (e.target as HTMLInputElement).value);
                if (e.key === "Escape") setRenameFolderId(null);
              }}
              className="rounded-[8px] border border-brand bg-white px-2 py-1 text-sm font-bold focus:outline-none"
            />
          ) : (
            <button
              onClick={() => setRenameFolderId(openFolderObj.id)}
              className="inline-flex items-center gap-1.5 text-sm font-bold hover:text-brand-strong"
              title="Переименовать папку"
            >
              {openFolderObj.name} <Pencil size={13} />
            </button>
          )}
          <button
            onClick={() => removeFolder(openFolderObj.id)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-sm font-semibold text-red-600 hover:bg-red-50"
          >
            <Trash2 size={14} /> Удалить папку
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold text-ink-soft">Кол-во курсов {filtered.length}</span>
        <span className="h-px flex-1 border-b border-dashed border-hairline" />
        {!openFolderObj && (
          <button
            onClick={createEmptyFolder}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline bg-white px-3 py-1.5 text-sm font-semibold text-ink-soft hover:text-ink"
          >
            <FolderPlus size={15} /> Новая папка
          </button>
        )}
      </div>

      {createOpen && (
        <CreateCourseDialog onClose={() => setCreateOpen(false)} onCreate={add} />
      )}

      {courses.length === 0 ? (
        <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          Пока нет курсов. Создайте первый — например, «ЕГЭ Английский».
        </p>
      ) : filtered.length === 0 ? (
        <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          По запросу ничего не нашлось
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 xl:grid-cols-4" onDragOver={(e) => e.preventDefault()}>
          {!openFolderObj &&
            folders.map((f) => (
              <div
                key={`folder-${f.id}`}
                className="group/folder"
                onDragOver={(e) => {
                  e.preventDefault();
                  setHoverTarget(`f${f.id}`);
                }}
                onDragLeave={() => setHoverTarget((v) => (v === `f${f.id}` ? null : v))}
                onDrop={(e) => {
                  e.preventDefault();
                  dropOnFolder(f.id);
                }}
              >
                <div className="relative">
                  <button
                    onClick={() => setOpenFolder(f.id)}
                    title={`Открыть папку «${f.name}»`}
                    className={`flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-[20px] bg-gradient-to-br from-[#eef0f4] to-[#f8f9fb] ring-1 ring-black/5 transition ${
                      hoverTarget === `f${f.id}` ? "ring-2 ring-brand/70" : "hover:ring-2 hover:ring-brand/40"
                    }`}
                  >
                    {f.coverUrl ? (
                      <img src={f.coverUrl} alt={f.name} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                      <>
                        <Folder size={46} strokeWidth={1.6} className="text-[#8a93a6]" />
                        <span className="text-xs font-semibold text-[#7a8398]">{f.courseIds.length} курсов</span>
                      </>
                    )}
                  </button>
                  {/* обложка папки — появляется при наведении */}
                  <label
                    title={f.coverUrl ? "Сменить обложку папки" : "Добавить обложку папки"}
                    className="absolute right-2 top-2 cursor-pointer rounded-[10px] bg-white/90 p-1.5 text-ink-soft opacity-0 shadow-sm ring-1 ring-black/5 transition hover:text-ink group-hover/folder:opacity-100"
                  >
                    <ImageIcon size={15} />
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadFolderCover(f.id, file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {f.coverUrl && (
                    <button
                      onClick={() => void removeFolderCover(f.id)}
                      title="Убрать обложку"
                      className="absolute right-2 bottom-2 rounded-[10px] bg-white/90 p-1.5 text-ink-soft opacity-0 shadow-sm ring-1 ring-black/5 transition hover:text-red-600 group-hover/folder:opacity-100"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-1">
                  <button
                    onClick={() => setOpenFolder(f.id)}
                    className="min-w-0 flex-1 truncate text-left text-sm font-semibold hover:text-brand-strong"
                  >
                    {f.name}
                  </button>
                  <button onClick={() => setRenameFolderId(f.id)} className="rounded p-1 text-ink-soft/70 hover:text-ink" title="Переименовать папку">
                    <Pencil size={13} />
                  </button>
                  <button onClick={() => removeFolder(f.id)} className="rounded p-1 text-ink-soft/70 hover:text-red-600" title="Удалить папку">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          {filtered.map((c, i) => (
            <CourseTile
              key={c.id}
              course={c}
              first={i === 0}
              last={i === filtered.length - 1}
              onRename={(t) => rename(c, t)}
              onRemove={() => remove(c)}
              onMove={(d) => move(c, d)}
              draggable
              dragging={dragCourse === c.id}
              highlight={hoverTarget === `c${c.id}`}
              inFolder={openFolder !== null}
              onDragStart={() => setDragCourse(c.id)}
              onDragEnd={() => {
                setDragCourse(null);
                setHoverTarget(null);
              }}
              onDragOver={() => setHoverTarget(`c${c.id}`)}
              onDragLeave={() => setHoverTarget((v) => (v === `c${c.id}` ? null : v))}
              onDrop={() => dropOnCourse(c.id)}
              onTakeOut={() => takeOutOfFolder(c.id)}
            />
          ))}
          {filtered.length === 0 && (
            <p className="col-span-full rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
              {openFolderObj ? "В папке пока нет курсов — перетащите сюда плитку курса." : "Пока нет курсов."}
            </p>
          )}
        </div>
      )}

      {aiOpen && (
        <AICourseDialog
          onClose={() => setAiOpen(false)}
          onCreated={() => {
            setAiOpen(false);
            api.get<Course[]>("/api/courses").then(setCourses);
          }}
        />
      )}
    </div>
  );
}

// CourseTile — плитка курса: мятная «обложка» с монограммой + меню «⋯»,
// название под плиткой (клик по плитке и названию открывает курс).
function CourseTile({
  course,
  first,
  last,
  onRename,
  onRemove,
  onMove,
  draggable = false,
  dragging = false,
  highlight = false,
  inFolder = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onTakeOut,
}: {
  course: Course;
  first: boolean;
  last: boolean;
  onRename: (title: string) => void;
  onRemove: () => void;
  onMove: (dir: -1 | 1) => void;
  draggable?: boolean;
  dragging?: boolean;
  highlight?: boolean;
  inFolder?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onDragOver?: () => void;
  onDragLeave?: () => void;
  onDrop?: () => void;
  onTakeOut?: () => void;
}) {
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  const letter = (course.title.trim()[0] ?? "К").toUpperCase();
  const open = () => nav(`/t/courses/${course.id}`);

  function saveRename() {
    const t = input.current?.value.trim();
    setEditing(false);
    if (t && t !== course.title) onRename(t);
  }

  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        if (!draggable) return;
        e.dataTransfer.setData("text/course", String(course.id));
        e.dataTransfer.effectAllowed = "move";
        onDragStart?.();
      }}
      onDragEnd={() => onDragEnd?.()}
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDragOver?.();
      }}
      onDragLeave={() => onDragLeave?.()}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      className={`${dragging ? "opacity-40" : ""} ${
        highlight ? "rounded-[22px] ring-2 ring-brand/70" : ""
      }`}
    >
      <div className="relative">
        <button
          onClick={open}
          className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-[20px] ring-1 ring-black/5 transition hover:ring-2 hover:ring-brand/70"
        >
          {course.coverUrl ? (
            <img
              src={course.coverUrl}
              alt={course.title}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#dff5f1] to-[#f3faf8] pb-2">
              <span className="select-none text-[3.4rem] font-extrabold leading-none text-[#0b6b63]/75">
                {letter}
              </span>
            </span>
          )}
        </button>
        <button
          onClick={() => setMenu((v) => !v)}
          title="действия"
          className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white text-ink-soft shadow-sm ring-1 ring-black/5 hover:text-ink"
        >
          <MoreHorizontal size={16} />
        </button>
        {menu && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
            <div className="absolute right-2 top-11 z-20 w-44 overflow-hidden rounded-[12px] border border-hairline bg-white py-1 shadow-xl">
              <MenuItem onClick={() => { setMenu(false); open(); }}>Открыть</MenuItem>
              {inFolder && (
                <MenuItem onClick={() => { setMenu(false); onTakeOut?.(); }}>Убрать из папки</MenuItem>
              )}
              <MenuItem onClick={() => { setMenu(false); setEditing(true); }}>Переименовать</MenuItem>
              <MenuItem disabled={first} onClick={() => { setMenu(false); onMove(-1); }}>Вверх</MenuItem>
              <MenuItem disabled={last} onClick={() => { setMenu(false); onMove(1); }}>Вниз</MenuItem>
              <MenuItem danger onClick={() => { setMenu(false); onRemove(); }}>Удалить</MenuItem>
            </div>
          </>
        )}
      </div>

      {editing ? (
        <input
          ref={input}
          defaultValue={course.title}
          onBlur={saveRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") saveRename();
            if (e.key === "Escape") setEditing(false);
          }}
          className="mt-2 w-full rounded-[8px] border border-brand bg-white px-2 py-1 text-sm font-bold focus:outline-none"
        />
      ) : (
        <button
          onClick={open}
          title={course.title}
          className="mt-2 block w-full truncate px-0.5 text-left text-sm font-bold text-ink hover:text-brand-strong"
        >
          {course.title}
        </button>
      )}
    </div>
  );
}

function MenuItem({
  children,
  onClick,
  danger,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium disabled:opacity-40 ${
        danger ? "text-danger hover:bg-red-50" : "text-ink hover:bg-brand-soft/60"
      }`}
    >
      {children}
    </button>
  );
}

// CreateCourseDialog — маленькое окно «Создать курс»: только название.
function CreateCourseDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (title: string, description: string, sections: boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [sections, setSections] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    setError("");
    try {
      await onCreate(t, description.trim(), sections);
    } catch (err) {
      setError(err instanceof Error ? err.message : "не получилось");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4 rounded-card bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-bold">Создать материал</h2>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Например: Английский для путешествий"
          className="w-full rounded-[10px] border border-hairline px-3 py-2 focus:border-brand focus:outline-none"
        />
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Описание (необязательно)"
          className="w-full rounded-[10px] border border-hairline px-3 py-2 text-sm focus:border-brand focus:outline-none"
        />
        <label className="flex cursor-pointer items-center justify-between rounded-[10px] border border-hairline px-3 py-2.5">
          <span className="text-sm font-semibold">Секции</span>
          <input
            type="checkbox"
            checked={sections}
            onChange={(e) => setSections(e.target.checked)}
            className="h-5 w-9 cursor-pointer appearance-none rounded-full bg-hairline transition checked:bg-brand relative before:absolute before:left-0.5 before:top-0.5 before:h-4 before:w-4 before:rounded-full before:bg-white before:transition checked:before:left-4.5"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-[10px] px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-brand-soft/60"
          >
            Отмена
          </button>
          <button
            disabled={!title.trim() || busy}
            className="rounded-[10px] bg-brand px-5 py-2 text-sm font-bold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            Создать
          </button>
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
      </form>
    </div>
  );
}

// AICourseDialog — «Сгенерировать курс с ИИ»: тема+уровень+объём → готовый курс.
function AICourseDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [topic, setTopic] = useState("");
  const [level, setLevel] = useState("B1");
  const [lessons, setLessons] = useState("4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputCls =
    "w-full rounded-[10px] border border-hairline bg-white px-3 py-2 focus:border-brand focus:outline-none";

  async function generate() {
    setBusy(true);
    setError("");
    try {
      await api.post<{ courseId: number }>("/api/ai/generate-course", {
        topic,
        level,
        lessons: Number(lessons),
      });
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "не получилось сгенерировать");
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
      onClick={busy ? undefined : onClose}
    >
      <div
        className="w-full max-w-lg space-y-4 rounded-card bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Sparkles size={18} className="text-brand-strong" /> Сгенерировать курс с ИИ
        </h2>
        <p className="text-sm text-ink-soft">
          Опишите материал — ИИ соберёт структуру (секции, уроки) и по 3 упражнения в каждый
          урок. Всё можно будет править как обычно. Займёт до минуты.
        </p>
        <input
          autoFocus
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Тема: Английский для путешествий, ЕГЭ Speaking…"
          className={inputCls}
        />
        <div className="grid grid-cols-2 gap-3">
          <select value={level} onChange={(e) => setLevel(e.target.value)} className={inputCls}>
            {["A1", "A2", "B1", "B2", "C1", "ЕГЭ", "TOEFL"].map((l) => (
              <option key={l} value={l}>
                Уровень: {l}
              </option>
            ))}
          </select>
          <select value={lessons} onChange={(e) => setLessons(e.target.value)} className={inputCls}>
            {[3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                Уроков: {n}
              </option>
            ))}
          </select>
        </div>
        {busy ? (
          <div className="flex items-center gap-3 rounded-[10px] bg-brand-soft/40 px-4 py-3 text-sm font-semibold text-brand-strong">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-strong border-t-transparent" />
            Генерируем курс: план, секции, уроки и упражнения…
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="rounded-[10px] px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-brand-soft/60"
            >
              Отмена
            </button>
            <button
              onClick={generate}
              disabled={!topic.trim()}
              className="rounded-[10px] bg-brand px-5 py-2 font-bold text-white hover:bg-brand-strong disabled:opacity-50"
            >
              Сгенерировать
            </button>
          </div>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    </div>
  );
}
