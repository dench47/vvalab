// «Другой урок» — выбор урока.
// Слева от обложки стрелка: ведёт к списку учебников (или к содержимому папки),
// из папки — ещё одна стрелка наверх, к общему списку.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, Eye, Folder, MoreHorizontal, Search, Share2, SlidersHorizontal, Users, X } from "lucide-react";
import { api } from "../../api";
import { useOutsideClick } from "../../lib/useOutsideClick";
import type { Course, CourseTree, Lesson } from "../../types";

type FolderInfo = { id: number; name: string; courseIds: number[] };

export default function LessonPicker({ currentLessonId, onPick, onClose, studentsCount, attachedIds = [], role = "teacher", token, classId }: {
  currentLessonId?: number;
  onPick: (lessonId: number) => void;
  onClose: () => void;
  studentsCount?: number;
  // уроки, которые учитель уже прикреплял к классу
  attachedIds?: number[];
  role?: "teacher" | "student";
  // для ученика: его токен и класс — список берём из ученического API
  token?: string;
  classId?: string;
}) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [bookID, setBookID] = useState<number | null>(null);
  const [tree, setTree] = useState<CourseTree | null>(null);
  const [openModules, setOpenModules] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"content" | "about">("content");
  const [filterOpen, setFilterOpen] = useState(false);
  const [onlyWithLessons, setOnlyWithLessons] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareNotice, setShareNotice] = useState("");
  // просмотр: содержимое учебника или список учебников (корень / содержимое папки)
  const [view, setView] = useState<{ kind: "book" } | { kind: "books"; folderId: number | null }>({ kind: "book" });
  const filterRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(filterRef, () => setFilterOpen(false), filterOpen);
  useOutsideClick(menuRef, () => setMenuOpen(false), menuOpen);

  useEffect(() => {
    if (role === "student") {
      // ученический список: курсы → модули → только прикреплённые уроки
      api.get<{ id: number; title: string; coverUrl?: string; description?: string; modules: CourseTree["modules"] }[]>(
        `/api/s/${token}/classes/${classId}/attached-lessons`,
      )
        .then((list) => {
          setStudentBooks(list);
          setCourses(
            list.map((c) => ({
              id: c.id,
              title: c.title,
              coverUrl: c.coverUrl ?? "",
              description: c.description ?? "",
              archived: false,
            })) as Course[],
          );
        })
        .catch(() => setCourses([]));
      return;
    }
    api.get<Course[]>("/api/courses")
      .then((list) => setCourses(list.filter((c) => !c.archived)))
      .catch(() => setCourses([]));
    api.get<FolderInfo[]>("/api/course-folders").then(setFolders).catch(() => setFolders([]));
  }, [role, token, classId]);

  // книги ученика вместе с содержимым: отдельный API не отдаёт дерево по курсу
  type StudentBook = { id: number; title: string; coverUrl?: string; description?: string; modules: CourseTree["modules"] };
  const [studentBooks, setStudentBooks] = useState<StudentBook[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // стартовый учебник — тот, в котором лежит текущий урок
  useEffect(() => {
    if (bookID !== null || !courses || !courses.length) return;
    // ученику список уже известен — ищем его урок без учительских запросов
    if (role === "student") {
      const own = studentBooks.find((b) => b.modules.some((m) => m.lessons.some((l) => l.id === currentLessonId)));
      setBookID(own?.id ?? courses[0].id);
      return;
    }
    let alive = true;
    (async () => {
      for (const c of courses) {
        try {
          const t = await api.get<CourseTree>(`/api/courses/${c.id}`);
          if (!alive) return;
          if (t.modules.some((m) => m.lessons.some((l) => l.id === currentLessonId))) {
            setBookID(c.id);
            setTree(t);
            setOpenModules(new Set());
            return;
          }
        } catch {
          // пропускаем
        }
      }
      if (alive) setBookID(courses[0].id);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courses, currentLessonId, bookID]);

  const book = (courses ?? []).find((c) => c.id === bookID) ?? null;
  const folderOfBook = book ? folders.find((f) => f.courseIds.includes(book.id)) ?? null : null;

  useEffect(() => {
    if (!book?.id) return;
    if (role === "student") {
      const found = studentBooks.find((b) => b.id === book.id);
      if (found) {
        setTree({ ...(found as unknown as CourseTree), course: found } as CourseTree);
        setOpenModules(new Set());
      }
      return;
    }
    let alive = true;
    api.get<CourseTree>(`/api/courses/${book.id}`)
      .then((t) => {
        if (!alive) return;
        setTree(t);
        setOpenModules(new Set());
      })
      .catch(() => alive && setTree(null));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book?.id]);

  const q = query.trim().toLowerCase();
  const attached = useMemo(() => new Set(attachedIds), [attachedIds]);
  const isAttached = (lessonId: number) => attached.has(lessonId);
  const modules = useMemo(() => {
    if (!tree) return [];
    return tree.modules
      .map((m) => ({
        ...m,
        lessons: m.lessons
          .filter((l) => role === "teacher" || isAttached(l.id)) // ученик видит только прикреплённые
          .filter((l) => !q || l.title.toLowerCase().includes(q) || m.title.toLowerCase().includes(q)),
      }))
      .filter((m) => (onlyWithLessons ? m.lessons.length > 0 : true))
      .filter((m) => !q || m.lessons.length > 0 || m.title.toLowerCase().includes(q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, q, onlyWithLessons, role, attached]);

  function toggleModule(id: number) {
    setOpenModules((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // стрелка слева: из учебника — к его папке/списку, из папки — наверх
  function goBack() {
    if (view.kind === "book") {
      setView({ kind: "books", folderId: folderOfBook?.id ?? null });
      return;
    }
    if (view.folderId !== null) {
      setView({ kind: "books", folderId: null });
      return;
    }
    onClose();
  }
  const canGoBack = view.kind === "book" || view.folderId !== null;

  function openBook(id: number) {
    setBookID(id);
    setTab("content");
    setQuery("");
    setView({ kind: "book" });
  }

  const scopeCourses = (courses ?? []).filter((c) => {
    const fid = (c as { folderId?: number | null }).folderId ?? null;
    if (view.kind === "books") return fid === view.folderId;
    return false;
  });
  const rootFolders = folders;

  return (
    <div className="fixed inset-0 z-[300] overflow-y-auto bg-[#565a70]/60">
      <div className="sticky top-0 z-10 flex h-16 items-center gap-4 bg-white px-4 sm:px-6">
        <a href="/t" className="flex w-[264px] shrink-0 items-center">
          <img src="/images/vvlab-mark.png" alt="VVLab" className="h-[26px] w-auto" />
        </a>
        <button
          onClick={onClose}
          className="inline-flex items-center gap-2 rounded-[10px] bg-page px-4 py-2 text-sm font-semibold text-ink-soft hover:text-ink"
        >
          <ChevronLeft size={16} /> В класс
        </button>
      </div>

      <div className="mx-auto w-full max-w-[1030px] px-4 pb-16 pt-6">
        <div className="overflow-hidden rounded-[20px] bg-white shadow-2xl">
          {view.kind === "book" ? (
            <div className="flex items-stretch gap-4 px-4 pt-5">
              <button
                onClick={goBack}
                className="grid w-[56px] shrink-0 place-items-center rounded-[12px] bg-page text-ink-soft hover:text-ink"
                title={folderOfBook ? `К папке «${folderOfBook.name}»` : "К списку учебников"}
              >
                <ChevronLeft size={22} />
              </button>
              <div className="grid h-[160px] w-[120px] shrink-0 place-items-center overflow-hidden rounded-[10px] bg-page">
                {book?.coverUrl ? (
                  <img src={book.coverUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-3xl font-black text-ink-soft">{(book?.title ?? "У")[0]}</span>
                )}
              </div>
              <div className="min-w-0 flex-1 pt-1">
                <p className="truncate text-[26px] font-black leading-tight">{book?.title ?? "Загрузка…"}</p>
                <p className="mt-1 text-sm text-ink-soft">Ваш учебник</p>
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700">
                  <Users size={13} /> {studentsCount ?? 0}
                </p>
                <div className="mt-6 flex items-center gap-2">
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(`${window.location.origin}/t/courses/${book?.id ?? ""}`);
                        setShareNotice("Ссылка скопирована");
                      } catch {
                        setShareNotice("Не удалось скопировать");
                      }
                      window.setTimeout(() => setShareNotice(""), 2000);
                    }}
                    className="inline-flex items-center gap-2 rounded-[10px] bg-page px-4 py-2 text-sm font-semibold text-ink-soft hover:text-ink"
                  >
                    <Share2 size={15} /> Поделиться
                  </button>
                  <div className="relative" ref={menuRef}>
                    <button
                      onClick={() => setMenuOpen((v) => !v)}
                      className="grid h-9 w-9 place-items-center rounded-[10px] bg-page text-ink-soft hover:text-ink"
                      title="Ещё"
                    >
                      <MoreHorizontal size={18} />
                    </button>
                    {menuOpen && book && (
                      <div className="absolute left-0 top-11 z-10 w-56 overflow-hidden rounded-[12px] border border-hairline bg-white py-1 text-sm shadow-2xl">
                        <a href={`/t/courses/${book.id}`} className="block px-3 py-2 hover:bg-page">Открыть учебник</a>
                        <a href={`/t/courses/${book.id}`} className="block px-3 py-2 hover:bg-page">Редактировать содержание</a>
                      </div>
                    )}
                  </div>
                  {shareNotice && <span className="text-xs font-semibold text-emerald-700">{shareNotice}</span>}
                </div>
              </div>
              <button onClick={onClose} className="self-start rounded-full p-2 text-ink-soft hover:bg-page" title="Закрыть">
                <X size={18} />
              </button>
            </div>
          ) : (
            <div className="flex items-stretch gap-4 px-4 pt-5">
              {canGoBack ? (
                <button
                  onClick={goBack}
                  className="grid w-[56px] shrink-0 place-items-center rounded-[12px] bg-page text-ink-soft hover:text-ink"
                  title={view.folderId !== null ? "Наверх" : "Закрыть"}
                >
                  <ChevronLeft size={22} />
                </button>
              ) : (
                <span className="w-[56px] shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[26px] font-black leading-tight">
                  {view.folderId !== null ? folders.find((f) => f.id === view.folderId)?.name ?? "Папка" : "Учебники"}
                </p>
                <p className="mt-1 text-sm text-ink-soft">
                  {view.folderId !== null ? "Выберите учебник из папки" : "Выберите учебник, чтобы открыть уроки"}
                </p>
              </div>
              <button onClick={onClose} className="self-start rounded-full p-2 text-ink-soft hover:bg-page" title="Закрыть">
                <X size={18} />
              </button>
            </div>
          )}

          {view.kind === "book" ? (
            <>
              <div className="mt-6 flex items-center gap-6 border-b border-hairline px-4">
                <button
                  onClick={() => setTab("content")}
                  className={`-mb-px border-b-2 pb-2.5 text-[17px] font-bold ${
                    tab === "content" ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft"
                  }`}
                >
                  Содержание
                </button>
                <button
                  onClick={() => setTab("about")}
                  className={`-mb-px border-b-2 pb-2.5 text-[17px] font-bold ${
                    tab === "about" ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft"
                  }`}
                >
                  Описание
                </button>
              </div>

              {tab === "content" ? (
                <div className="px-4 py-4">
                  <div className="flex items-center gap-3">
                    <label className="flex h-11 flex-1 items-center gap-2 rounded-[10px] border border-hairline px-3 text-sm text-ink-soft">
                      <Search size={16} />
                      <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Поиск уроков"
                        className="h-full w-full bg-transparent outline-none placeholder:text-ink-soft"
                      />
                    </label>
                    <div className="relative" ref={filterRef}>
                      <button
                        onClick={() => setFilterOpen((v) => !v)}
                        className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-page px-4 text-sm font-semibold text-ink-soft hover:text-ink"
                      >
                        <SlidersHorizontal size={16} /> Фильтр
                      </button>
                      {filterOpen && (
                        <div className="absolute right-0 top-12 z-10 w-56 rounded-[12px] border border-hairline bg-white p-2 text-sm shadow-2xl">
                          <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-page">
                            <input
                              type="checkbox"
                              checked={onlyWithLessons}
                              onChange={() => setOnlyWithLessons((v) => !v)}
                            />
                            Только с уроками
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 divide-y divide-hairline">
                    {modules.map((m) => {
                      const isOpen = openModules.has(m.id);
                      return (
                        <div key={m.id}>
                          <button onClick={() => toggleModule(m.id)} className="flex w-full items-center gap-4 py-4 text-left">
                            <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-brand-soft text-base font-black text-brand-strong">
                              {m.coverUrl ? <img src={m.coverUrl} alt="" className="h-full w-full object-cover" /> : (m.title.trim()[0] || "Р").toUpperCase()}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">
                              {m.title}
                              {role === "teacher" && (
                                <span className="ml-3 align-middle text-sm font-normal text-ink-soft">
                                  Добавлено уроков: {m.lessons.filter((l) => isAttached(l.id)).length} из {m.lessons.length}
                                </span>
                              )}
                            </span>
                            <ChevronDown size={18} className={`shrink-0 text-ink-soft transition-transform ${isOpen ? "rotate-180" : ""}`} />
                          </button>
                          {isOpen && (
                            <div className="pb-3 pl-[64px]">
                              {m.lessons.length === 0 && <p className="py-2 text-sm text-ink-soft">Уроков нет</p>}
                              {m.lessons.map((l: Lesson) => (
                                <button
                                  key={l.id}
                                  onClick={() => onPick(l.id)}
                                  className={`group/lesson relative flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left text-[15px] transition-colors hover:bg-[#f2f4fa] ${
                                    l.id === currentLessonId ? "bg-brand-soft/40 font-semibold text-brand-strong" : ""
                                  } ${role === "teacher" && !isAttached(l.id) ? "opacity-45" : ""}`}
                                >
                                  <span className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-white text-xs font-bold text-ink-soft ring-1 ring-hairline">
                                    {l.coverUrl ? <img src={l.coverUrl} alt="" className="h-full w-full object-cover" /> : (l.title.trim()[0] || "У")}
                                    {role === "teacher" && !isAttached(l.id) && (
                                      <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-white text-[#8a93a6] shadow ring-1 ring-black/5">
                                        <Eye size={10} />
                                      </span>
                                    )}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate">{l.title}</span>
                                  <span className="hidden shrink-0 items-center gap-2 group-hover/lesson:flex">
                                    <span className="rounded-[8px] bg-white px-3 py-1.5 text-[13px] font-bold text-[#1aa7d8] ring-1 ring-[#22b7e8]/40">
                                      Открыть урок
                                    </span>
                                  </span>
                                  {l.id === currentLessonId && (
                                    <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand">
                                      текущий
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {tree && modules.length === 0 && <p className="py-8 text-center text-sm text-ink-soft">Ничего не найдено</p>}
                  </div>
                </div>
              ) : (
                <div className="px-4 py-5 text-sm text-ink">
                  {book?.description?.trim() || "Описание учебника пока не заполнено."}
                </div>
              )}
            </>
          ) : (
            <div className="px-4 py-4">
              <div className="divide-y divide-hairline">
                {view.folderId === null &&
                  rootFolders.map((f) => (
                    <button
                      key={`f${f.id}`}
                      onClick={() => setView({ kind: "books", folderId: f.id })}
                      className="flex w-full items-center gap-4 py-3 text-left"
                    >
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-[#eef0f4] text-[#8a93a6]">
                        <Folder size={22} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{f.name}</span>
                      <span className="shrink-0 text-sm text-ink-soft">{f.courseIds.length} курсов</span>
                    </button>
                  ))}
                {scopeCourses.map((c) => (
                  <button key={c.id} onClick={() => openBook(c.id)} className="flex w-full items-center gap-4 py-3 text-left">
                    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-page text-base font-black text-ink-soft">
                      {c.coverUrl ? <img src={c.coverUrl} alt="" className="h-full w-full object-cover" /> : (c.title.trim()[0] || "У")}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[17px] font-semibold">{c.title}</span>
                    {c.id === bookID && (
                      <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand">текущий</span>
                    )}
                  </button>
                ))}
                {scopeCourses.length === 0 && view.folderId !== null && (
                  <p className="py-8 text-center text-sm text-ink-soft">В папке пока нет учебников</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
