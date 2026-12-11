// Страница материала: разделы → уроки (никакого
// уровня «модулей»). Порядок перетаскиванием, публикация, копирование уроков.
import { FormEvent, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronDown, ChevronRight, Copy, Image as ImageIcon, Plus, Trash2, X } from "lucide-react";
import { api } from "../../api";
import type { Course, CourseTree, Lesson, Module, ModuleTree } from "../../types";
import SortableList from "../../components/SortableList";
import InlineEdit from "../../components/InlineEdit";

const SECTION_TINTS = ["#EFE9FB", "#E4F0FB", "#FBEDE4", "#E7F4E9", "#FBEAEF", "#EEF1DA"];

export default function CourseDetail() {
  const { id } = useParams();
  const [tree, setTree] = useState<CourseTree | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get<CourseTree>(`/api/courses/${id}`)
      .then(setTree)
      .catch((e) => setError(e.message));
  }, [id]);

  if (tree === null) {
    return <p className="text-ink-soft">{error || "Загружаем…"}</p>;
  }
  return <CourseView tree={tree} setTree={setTree} courseID={Number(id)} />;
}

// CreateSectionDialog — «Создать раздел»: поле в диалоге, как «Создать курс».
function CreateSectionDialog({
  courseID,
  onClose,
  onCreated,
}: {
  courseID: number;
  onClose: () => void;
  onCreated: (m: ModuleTree) => void;
}) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    setError("");
    try {
      const m = await api.post<Module>(`/api/courses/${courseID}/modules`, {
        title: t,
        parentId: 0,
      });
      onCreated({ ...m, lessons: [] });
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
        <h2 className="text-lg font-bold">Новый раздел</h2>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Например: TENSES"
          className="w-full rounded-[10px] border border-hairline px-3 py-2 focus:border-brand focus:outline-none"
        />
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

function CourseView({
  tree,
  setTree,
  courseID,
}: {
  tree: CourseTree;
  setTree: (t: CourseTree) => void;
  courseID: number;
}) {
  const [newLesson, setNewLesson] = useState<{ moduleID: number; title: string } | null>(null);
  const [copyLesson, setCopyLesson] = useState<Lesson | null>(null);
  const [sectionDialog, setSectionDialog] = useState(false);
  const [openSections, setOpenSections] = useState<Set<number>>(new Set());

  function toggleSection(id: number) {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function reload() {
    api.get<CourseTree>(`/api/courses/${courseID}`).then(setTree).catch(() => {});
  }

  async function renameCourse(title: string) {
    const upd = await api.patch<Course>(`/api/courses/${courseID}`, {
      title,
      description: tree.description,
      coverUrl: tree.coverUrl ?? "",
    });
    setTree({ ...tree, ...upd });
  }

  // обложка-плитка курса (видна в списке курсов)
  async function uploadCover(file: File) {
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const m = await api.upload<{ url: string }>("/api/media", form);
      const upd = await api.patch<Course>(`/api/courses/${courseID}`, {
        title: tree.title,
        description: tree.description,
        coverUrl: m.url,
      });
      setTree({ ...tree, ...upd });
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "не удалось загрузить обложку");
    }
  }

  async function removeCover() {
    const upd = await api.patch<Course>(`/api/courses/${courseID}`, {
      title: tree.title,
      description: tree.description,
      coverUrl: "",
    });
    setTree({ ...tree, ...upd });
  }

  const sections = tree.modules.filter((m) => !m.parentId);

  function replaceModule(updated: Module) {
    setTree({
      ...tree,
      modules: tree.modules.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)),
    });
  }

  async function addSection(m: ModuleTree) {
    setSectionDialog(false);
    setTree({ ...tree, modules: [...tree.modules, m] });
  }

  async function renameModule(m: Module, title: string) {
    const upd = await api.patch<Module>(`/api/courses/modules/${m.id}`, { title });
    replaceModule(upd);
  }

  // картинка раздела: как обложка курса, но у каждой секции своя
  async function uploadSectionCover(m: ModuleTree, file: File) {
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const media = await api.upload<{ url: string }>("/api/media", form);
      const upd = await api.patch<Module>(`/api/courses/modules/${m.id}`, {
        title: m.title,
        coverUrl: media.url,
      });
      replaceModule(upd);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "не удалось загрузить картинку");
    }
  }

  async function removeModule(m: Module) {
    if (!window.confirm(`Удалить раздел «${m.title}» со всем содержимым?`)) return;
    await api.del(`/api/courses/modules/${m.id}`);
    setTree({ ...tree, modules: tree.modules.filter((x) => x.id !== m.id) });
  }

  async function orderModules(ids: string[]) {
    const numeric = ids.map(Number);
    setTree({
      ...tree,
      modules: numeric.map((mid) => tree.modules.find((m) => m.id === mid)!),
    });
    await api.put(`/api/courses/${courseID}/modules/order`, { ids: numeric });
  }

  async function addLesson(moduleID: number, title: string) {
    const l = await api.post<Lesson>(`/api/courses/modules/${moduleID}/lessons`, { title });
    setTree({
      ...tree,
      modules: tree.modules.map((m) =>
        m.id === moduleID ? { ...m, lessons: [...m.lessons, l] } : m,
      ),
    });
    setNewLesson(null);
  }

  function replaceLesson(l: Lesson) {
    setTree({
      ...tree,
      modules: tree.modules.map((m) => ({
        ...m,
        lessons: m.lessons.map((x) => (x.id === l.id ? l : x)),
      })),
    });
  }

  async function removeLesson(l: Lesson) {
    if (!window.confirm(`Удалить урок «${l.title}»?`)) return;
    await api.del(`/api/courses/lessons/${l.id}`);
    setTree({
      ...tree,
      modules: tree.modules.map((m) => ({
        ...m,
        lessons: m.lessons.filter((x) => x.id !== l.id),
      })),
    });
  }

  async function orderLessons(moduleID: number, ids: string[]) {
    const numeric = ids.map(Number);
    setTree({
      ...tree,
      modules: tree.modules.map((m) => {
        if (m.id !== moduleID) return m;
        const byID = new Map(m.lessons.map((l) => [String(l.id), l]));
        return { ...m, lessons: numeric.map((n) => byID.get(String(n))!) };
      }),
    });
    await api.put(`/api/courses/modules/${moduleID}/lessons/order`, { ids: numeric });
  }

  const lessonsList = (m: ModuleTree) => {
    const lessons = m.lessons ?? [];
    return (
      <div>
        {lessons.length === 0 ? (
          <p className="px-2 py-3 text-center text-sm text-ink-soft/70">уроков пока нет</p>
        ) : (
          <SortableList
            listClassName="space-y-0.5"
            rows={lessons.map((l, i) => ({
              id: String(l.id),
              content: (
                <LessonCard
                  lesson={l}
                  index={i + 1}
                        onRemove={() => removeLesson(l)}
                  onDuplicate={() => setCopyLesson(l)}
                />
              ),
            }))}
            onOrder={(ids) => orderLessons(m.id, ids)}
          />
        )}

        {newLesson?.moduleID === m.id && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newLesson.title.trim()) addLesson(m.id, newLesson.title.trim());
            }}
            className="mt-2 flex gap-2"
          >
            <input
              autoFocus
              name="lessonTitle"
              value={newLesson.title}
              onChange={(e) => setNewLesson({ moduleID: m.id, title: e.target.value })}
              placeholder="Название урока"
              className="min-w-0 flex-1 rounded-[10px] border border-hairline bg-white px-3 py-2 text-sm focus:border-brand focus:outline-none"
            />
            <button className="shrink-0 rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-strong">
              Добавить
            </button>
            <button
              type="button"
              onClick={() => setNewLesson(null)}
              className="shrink-0 rounded-[10px] px-3 py-2 text-sm text-ink-soft hover:bg-brand-soft/60"
            >
              Отмена
            </button>
          </form>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      <header>
        <Link to="/t/courses" className="text-sm text-ink-soft hover:text-ink">
          ← Курсы
        </Link>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className="min-w-0 text-3xl font-bold tracking-tight">
            <InlineEdit value={tree.title} onSave={renameCourse} />
          </h1>
          <div className="flex shrink-0 items-center gap-2">
            <label
              className="flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-hairline bg-white px-3 py-2 text-sm font-semibold text-ink-soft hover:border-brand hover:text-ink"
              title="обложка курса в списке курсов"
            >
              <ImageIcon size={15} />
              {tree.coverUrl ? "Сменить обложку" : "Обложка"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadCover(f);
                  e.target.value = "";
                }}
              />
            </label>
            {tree.coverUrl && (
              <>
                <img
                  src={tree.coverUrl}
                  alt="обложка"
                  className="h-10 w-14 rounded-[8px] object-cover ring-1 ring-black/5"
                />
                <button
                  onClick={removeCover}
                  title="убрать обложку"
                  className="rounded-[10px] p-2 text-ink-soft/60 hover:bg-red-50 hover:text-danger"
                >
                  <Trash2 size={15} />
                </button>
              </>
            )}
          </div>
        </div>
        <p className="mt-1 text-sm text-ink-soft">Разделы с уроками</p>
      </header>

      {sections.length === 0 && (
        <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          В материале пока нет разделов. Создайте первый — например, «TENSES» или «Чтение».
        </p>
      )}

      {sections.length > 0 && (
        <div className="space-y-3">
          {sections.map((m, idx) => {
            const open = openSections.has(m.id);
            return (
              <div key={m.id} className="overflow-hidden rounded-[14px] border border-hairline bg-white">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => toggleSection(m.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") toggleSection(m.id);
                  }}
                  className="group flex w-full cursor-pointer items-center gap-3 p-3 text-left hover:bg-page/60"
                >
                  {m.coverUrl ? (
                    <img
                      src={m.coverUrl}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-[10px] object-cover ring-1 ring-black/5"
                    />
                  ) : (
                    <span
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] text-lg font-black text-ink/60"
                      style={{ background: SECTION_TINTS[m.id % SECTION_TINTS.length] }}
                    >
                      {idx + 1}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-bold">
                      <InlineEdit value={m.title} onSave={(v) => renameModule(m, v)} hidePencil />
                    </h2>
                    <p className="text-xs text-ink-soft">{m.lessons.length} уроков</p>
                  </div>
                  <div
                    className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label
                      className="cursor-pointer rounded-[10px] p-2 text-ink-soft/70 hover:bg-brand-soft/60 hover:text-ink"
                      title="картинка раздела"
                    >
                      <ImageIcon size={15} />
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) uploadSectionCover(m, f);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    <button
                      onClick={() => setNewLesson({ moduleID: m.id, title: "" })}
                      className="flex items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-sm font-semibold text-ink-soft hover:bg-brand-soft/60 hover:text-ink"
                      title="добавить урок"
                    >
                      <Plus size={15} /> Урок
                    </button>
                    <button
                      onClick={() => removeModule(m)}
                      title="удалить раздел"
                      className="rounded-[10px] p-2 text-ink-soft/60 hover:bg-red-50 hover:text-danger"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <ChevronRight
                    size={18}
                    className={`shrink-0 text-ink-soft transition-transform ${open ? "rotate-90" : ""}`}
                  />
                </div>
                {open && (
                  <div className="border-t border-hairline/70 px-3 pb-3">
                    <div className="ml-4 mt-2 border-l border-hairline/70 pl-4">{lessonsList(m)}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {sectionDialog && (
        <CreateSectionDialog
          courseID={courseID}
          onClose={() => setSectionDialog(false)}
          onCreated={addSection}
        />
      )}

      {copyLesson && (
        <CopyLessonDialog
          lesson={copyLesson}
          currentCourseID={courseID}
          onClose={() => setCopyLesson(null)}
          onCopied={reload}
        />
      )}
    </div>
  );
}

// CopyLessonDialog — куда скопировать урок: курс + раздел.
function CopyLessonDialog({
  lesson,
  currentCourseID,
  onClose,
  onCopied,
}: {
  lesson: Lesson;
  currentCourseID: number;
  onClose: () => void;
  onCopied: () => void;
}) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [courseId, setCourseId] = useState<number>(currentCourseID);
  const [modules, setModules] = useState<ModuleTree[] | null>(null);
  const [moduleId, setModuleId] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    api.get<Course[]>("/api/courses").then(setCourses).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setModules(null);
    setModuleId(0);
    if (!courseId) return;
    api
      .get<CourseTree>(`/api/courses/${courseId}`)
      .then((t) => {
        const roots = (t?.modules ?? []).filter((m) => !m.parentId);
        setModules(roots);
        if (roots.length) setModuleId(roots[0].id);
      })
      .catch((e) => setError(e.message));
  }, [courseId]);

  async function copy() {
    if (!moduleId) return;
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/courses/lessons/${lesson.id}/duplicate`, { moduleId });
      setDone(true);
      setTimeout(() => {
        onCopied();
        onClose();
      }, 600);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось скопировать");
      setBusy(false);
    }
  }

  const selectCls =
    "w-full rounded-[10px] border border-hairline bg-white px-3 py-2 text-sm focus:border-brand focus:outline-none";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-card bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center justify-between gap-3">
          <h3 className="text-lg font-bold">Копировать урок</h3>
          <button
            onClick={onClose}
            className="rounded-[10px] p-1.5 text-ink-soft hover:bg-brand-soft/60 hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>
        <p className="mb-4 truncate text-sm text-ink-soft">«{lesson.title}» со всеми упражнениями</p>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-soft">Материал</span>
            <select
              value={courseId}
              onChange={(e) => setCourseId(Number(e.target.value))}
              className={selectCls}
            >
              {(courses ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-soft">Раздел</span>
            <select
              value={moduleId}
              onChange={(e) => setModuleId(Number(e.target.value))}
              disabled={!modules || modules.length === 0}
              className={selectCls}
            >
              {(modules ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </label>
          {error && <p className="text-sm text-danger">{error}</p>}
          <button
            onClick={copy}
            disabled={busy || !moduleId}
            className="w-full rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            {done ? "Скопировано ✓" : busy ? "Копируем…" : "Скопировать"}
          </button>
        </div>
      </div>
    </div>
  );
}

// LessonCard — строка урока внутри раздела: плитка-иконка, название,
// справа статус и действия (список смещён вправо).
function LessonCard({
  lesson,
  index,
  onRemove,
  onDuplicate,
}: {
  lesson: Lesson;
  index: number;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const tint = SECTION_TINTS[index % SECTION_TINTS.length];
  return (
    <div className="group flex items-center gap-3 rounded-[10px] px-2 py-1 hover:bg-page/70">
      <Link to={`/t/lessons/${lesson.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        {lesson.coverUrl ? (
          <img
            src={lesson.coverUrl}
            alt=""
            className="h-8 w-8 shrink-0 rounded-[8px] object-cover ring-1 ring-black/5"
          />
        ) : (
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[11px] font-black text-ink-soft"
            style={{ background: tint }}
          >
            {index}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-semibold">{lesson.title}</span>
        {(lesson.timeLimitSec ?? 0) > 0 && (
          <span className="shrink-0 rounded-full bg-page px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
            {Math.round((lesson.timeLimitSec ?? 0) / 60)} мин
          </span>
        )}
      </Link>
      <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
        <button
          onClick={onDuplicate}
          title="дублировать урок"
          className="rounded-[8px] p-1.5 text-ink-soft/60 hover:bg-brand-soft/60 hover:text-ink"
        >
          <Copy size={14} />
        </button>
        <button
          onClick={onRemove}
          title="удалить урок"
          className="rounded-[8px] p-1.5 text-ink-soft/60 hover:bg-red-50 hover:text-danger"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}
