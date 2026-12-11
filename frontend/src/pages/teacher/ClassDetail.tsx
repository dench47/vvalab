// Карточка класса: участники, закреплённый урок и вход в комнату.
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams, Link } from "react-router-dom";
import { ArrowLeft, BookOpen, Check, ChevronDown, ChevronRight, DoorOpen, Pin, Trash2, Users, X } from "lucide-react";
import { api } from "../../api";
import type { Class, ClassHomework, ClassStats, ClassStudent, Course, CourseTree, Lesson, Student } from "../../types";

type ClassDetail = { class: Class; students: ClassStudent[] };

export default function ClassDetailPage() {
  const { id } = useParams();
  const classID = Number(id);
  const nav = useNavigate();
  const [data, setData] = useState<ClassDetail | null>(null);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [homework, setHomework] = useState<ClassHomework[]>([]);
  const [stats, setStats] = useState<ClassStats | null>(null);
  // переход из меню комнаты: /t/classes/:id?stats=1 сразу открывает статистику
  const [search] = useSearchParams();
  const [lessonTrees, setLessonTrees] = useState<CourseTree[]>([]);
  const [openCourses, setOpenCourses] = useState<Set<number>>(new Set());
  const [openModules, setOpenModules] = useState<Set<number>>(new Set());
  const [addOpen, setAddOpen] = useState(false);
 // добавление ученика: по ссылке-приглашению, вручную (почта+пароль) или из существующих
  const [invite, setInvite] = useState<{ code: string; url: string; mail?: boolean } | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteNote, setInviteNote] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string; mailed: boolean } | null>(null);
  const [copied, setCopied] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = () =>
    Promise.all([
      api.get<ClassDetail>(`/api/classes/${classID}`),
      api.get<Student[]>("/api/students"),
      api.get<ClassHomework[]>(`/api/classes/${classID}/homework`),
    ])
      .then(([d, s, hw]) => {
        setData(d);
        setAllStudents(s);
        setHomework(hw);
      })
      .catch((e) => setError(e.message));

  useEffect(() => {
    if (search.get("stats") === "1") openStats().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    load();
  }, [classID]);

  useEffect(() => {
    if (!data || lessonTrees.length) return;
    api
      .get<Course[]>("/api/courses")
      .then(async (courses) => {
        const trees = await Promise.all(courses.map((c) => api.get<CourseTree>(`/api/courses/${c.id}`)));
        setLessonTrees(trees);
      })
      .catch(() => {});
  }, [data, lessonTrees.length]);

  async function deleteClass() {
    setDeleting(true);
    setError("");
    try {
      await api.del(`/api/classes/${classID}`);
      window.location.assign("/t/classes");
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось удалить класс");
      setDeleting(false);
      setDeleteOpen(false);
    }
  }

  const members = useMemo(
    () => new Set((data?.students ?? []).map((s) => s.studentId)),
    [data],
  );

  async function loadInvite() {
    try {
      setInvite(await api.get<{ code: string; url: string; mail: boolean }>(`/api/classes/${classID}/invite`));
      setCopied("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось получить ссылку");
    }
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      setCopied("");
    }
  }

  async function sendInviteEmail() {
    setError("");
    setInviteNote("");
    try {
      const res = await api.post<{ sent: boolean; url?: string }>(`/api/classes/${classID}/invite/email`, {
        email: inviteEmail,
      });
      if (res.sent) setInviteNote("Письмо отправлено");
      else setInviteNote("Почта не настроена — скопируйте ссылку и отправьте сами");
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось отправить письмо");
    }
  }

  async function createStudentManual() {
    setError("");
    setBusy(true);
    try {
      const res = await api.post<{ student: Student; password: string; mailed: boolean }>("/api/students", {
        name: manualName,
        email: manualEmail,
      });
      setCreated({ email: res.student.email, password: res.password, mailed: res.mailed });
      setManualName("");
      setManualEmail("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось создать ученика");
    } finally {
      setBusy(false);
    }
  }

  async function addStudents() {
    if (!selected.length) return;
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/classes/${classID}/students`, { studentIds: selected });
      setAddOpen(false);
      setSelected([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось добавить");
    } finally {
      setBusy(false);
    }
  }

  async function pin(lessonID: number) {
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/classes/${classID}/pin`, { lessonId: lessonID });
      setPinOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось закрепить");
    } finally {
      setBusy(false);
    }
  }

  async function removeStudent(studentID: number) {
    if (!confirm("Убрать ученика из класса?")) return;
    await api.del(`/api/classes/${classID}/students/${studentID}`);
    await load();
  }

  async function review(homeworkID: number, status: "revision" | "done") {
    await api.post(`/api/classes/${classID}/homework/${homeworkID}/review`, { status });
    await load();
  }

  async function openStats() {
    setStats(await api.get<ClassStats>(`/api/classes/${classID}/stats`));
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 text-ink-soft">
        {error || "Загружаем класс…"}
      </div>
    );
  }

  const c = data.class;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <Link to="/t/classes" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ArrowLeft size={15} /> Классы
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{c.name}</h1>
          <span className="mt-1 inline-block rounded-full bg-page px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
            {c.kind === "group" ? "Групповой класс" : c.kind === "marathon" ? "Марафон" : "Индивидуальные уроки"}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.kind !== "individual" && (
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold hover:border-brand"
            >
              <Users size={15} /> Ученики ({(data.students?.length ?? 0)})
            </button>
          )}
          {c.pinnedLessonId ? (
            <>
              <button
                onClick={() => nav(`/t/classes/${classID}/room`)}
                className="inline-flex items-center gap-1.5 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
              >
                <DoorOpen size={16} /> Войти в комнату
              </button>
              <button
                onClick={() => setPinOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold hover:border-brand"
              >
                <Pin size={15} /> Другой урок
              </button>
              <button
                onClick={openStats}
                className="inline-flex items-center gap-1.5 rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold hover:border-brand"
              >
                Статистика
              </button>
            </>
          ) : (
            <button
              onClick={() => setPinOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
            >
              <Pin size={15} /> Закрепить урок
            </button>
          )}
          <button
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-card border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"
            title="Удалить класс"
          >
            <Trash2 size={15} /> Удалить класс
          </button>
        </div>
      </div>

      {error && <p className="mt-4 rounded-card bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {deleteOpen && (
        <div className="fixed inset-0 z-[300] grid place-items-center bg-black/40 px-4" onClick={() => !deleting && setDeleteOpen(false)}>
          <div className="w-full max-w-md rounded-card bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">Удалить класс «{c.name}»?</h3>
            <p className="mt-2 text-sm text-ink-soft">
              Класс, его участники, домашки и статистика будут удалены. Ученики и их аккаунты останутся в списке учеников — класс можно создать заново.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button onClick={() => setDeleteOpen(false)} disabled={deleting} className="rounded-card border border-hairline px-4 py-2.5 text-sm font-semibold disabled:opacity-50">
                Отмена
              </button>
              <button onClick={() => void deleteClass()} disabled={deleting} className="rounded-card bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                {deleting ? "Удаляем…" : "Удалить"}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="mt-6 rounded-card border border-hairline bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Ученики</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={loadInvite}
              className="rounded-[10px] border border-hairline px-3 py-1.5 text-sm font-semibold hover:border-brand"
            >
              Ссылка-приглашение
            </button>
            {!(c.kind === "individual" && (data.students?.length ?? 0) >= 1) && (
              <button
                onClick={() => setAddOpen(true)}
                className="rounded-[10px] bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-strong"
              >
                Добавить ученика
              </button>
            )}
          </div>
        </div>
        {invite && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-page p-2">
            <input readOnly value={invite.url} className="min-w-0 flex-1 rounded-lg border border-hairline bg-white px-2 py-1.5 text-xs" />
            <button
              onClick={() => copy(invite.url, "head")}
              className="rounded-lg border border-hairline bg-white px-3 py-1.5 text-xs font-semibold"
            >
              {copied === "head" ? "Скопировано" : "Копировать"}
            </button>
          </div>
        )}
        <div className="mt-3 divide-y divide-hairline">
          {(data.students ?? []).map((s) => {
            const full = allStudents.find((x) => x.id === s.studentId);
            return (
              <div key={s.studentId} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{s.name}</p>
                  <p className="text-xs text-ink-soft">{full?.email || "без почты — вход по ссылке или коду"}</p>
                </div>
                <div className="flex items-center gap-2">
                  {full?.email && (
                    <button
                      onClick={async () => {
                        try {
                          const res = await api.post<{ email: string; password: string }>(`/api/students/${s.studentId}/password`);
                          window.alert(`Данные для входа:\nЛогин: ${res.email}\nПароль: ${res.password}`);
                        } catch (e) {
                          window.alert(e instanceof Error ? e.message : "не удалось получить пароль");
                        }
                      }}
                      className="rounded-lg border border-hairline px-3 py-1.5 text-xs font-semibold"
                    >
                      Пароль
                    </button>
                  )}
                  <button
                    onClick={() => removeStudent(s.studentId)}
                    className="rounded-lg px-2 py-1.5 text-xs font-semibold text-danger hover:bg-red-50"
                  >
                    убрать
                  </button>
                </div>
              </div>
            );
          })}
          {(data.students?.length ?? 0) === 0 && (
            <p className="py-4 text-sm text-ink-soft">
              В классе пока нет учеников. Добавьте по ссылке или вручную — ученик войдёт по почте и паролю.
            </p>
          )}
        </div>
      </section>

      <section className="mt-6 rounded-card border border-hairline bg-white p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Закреплённый урок</h2>
          {c.pinnedLessonId && c.pinnedLessonTitle && (
            <Link
              to={`/t/lessons/${c.pinnedLessonId}`}
              className="text-sm font-medium text-brand-strong hover:underline"
            >
              открыть в редакторе
            </Link>
          )}
        </div>
        <p className="mt-2 text-lg font-semibold">
          {c.pinnedLessonTitle || "Урок ещё не закреплён"}
        </p>
        {!c.pinnedLessonId && (
          <p className="mt-1 text-sm text-ink-soft">
            Закрепи урок, чтобы ученики увидели его в классе.
          </p>
        )}
      </section>

      <section className="mt-5 rounded-card border border-hairline bg-white p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Домашние работы</h2>
          <span className="text-sm text-ink-soft">{homework.length}</span>
        </div>
        <div className="mt-3 divide-y divide-hairline">
          {homework.map((h) => (
            <Link
              key={h.id}
              to={`/t/classes/${id}/homework/${h.id}`}
              className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-brand-strong"
            >
              <div className="min-w-0">
                <p className="font-medium">{h.studentName}</p>
                <p className="text-xs text-ink-soft">
                  {Array.isArray(h.blockIds) ? h.blockIds.length : 0} упражнений · {hwStatus(h.status)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-strong">
                Открыть <ChevronRight size={14} />
              </span>
            </Link>
          ))}
          {homework.length === 0 && (
            <p className="py-6 text-center text-sm text-ink-soft">
              Пока нет ДЗ. Добавь упражнение из комнаты.
            </p>
          )}
        </div>
      </section>

      {addOpen && (
        <Modal title="Добавить ученика" onClose={() => { setAddOpen(false); setCreated(null); }}>
          {error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {/* 1. по ссылке-приглашению */}
          <div className="rounded-card border border-hairline p-3">
            <p className="text-sm font-semibold">По ссылке</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              Отправьте ссылку ученику: он укажет имя, почту и пароль и сразу попадёт в этот класс.
            </p>
            {invite ? (
              <>
                <div className="mt-2 flex items-center gap-2">
                  <input readOnly value={invite.url} className="min-w-0 flex-1 rounded-lg border border-hairline bg-page px-2 py-2 text-xs" />
                  <button
                    onClick={() => copy(invite.url, "link")}
                    className="shrink-0 rounded-lg border border-hairline px-3 py-2 text-xs font-semibold"
                  >
                    {copied === "link" ? "Скопировано" : "Копировать"}
                  </button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="почта ученика (необязательно)"
                    className="min-w-0 flex-1 rounded-lg border border-hairline px-2 py-2 text-xs"
                  />
                  <button
                    onClick={sendInviteEmail}
                    disabled={!inviteEmail.includes("@")}
                    className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Отправить
                  </button>
                </div>
                {inviteNote && <p className="mt-1 text-xs text-emerald-700">{inviteNote}</p>}
              </>
            ) : (
              <button onClick={loadInvite} className="mt-2 rounded-lg border border-hairline px-3 py-2 text-xs font-semibold">
                Получить ссылку
              </button>
            )}
          </div>

          {/* 2. вручную: почта + имя → логин и пароль */}
          <div className="mt-3 rounded-card border border-hairline p-3">
            <p className="text-sm font-semibold">Вручную</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              Создадим аккаунт сразу: ученик войдёт по почте и паролю, которые вы получите ниже.
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Имя ученика"
                className="rounded-lg border border-hairline px-2 py-2 text-sm"
              />
              <input
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="Почта (логин)"
                className="rounded-lg border border-hairline px-2 py-2 text-sm"
              />
            </div>
            <button
              onClick={createStudentManual}
              disabled={busy || !manualName.trim() || !manualEmail.includes("@")}
              className="mt-2 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Создать ученика
            </button>
            {created && (
              <div className="mt-2 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">
                <p className="font-semibold">
                  Данные для входа{created.mailed ? " — письмо отправлено на почту" : ""}:
                </p>
                <p className="mt-1">Логин: <b>{created.email}</b></p>
                <p>Пароль: <b>{created.password}</b></p>
                <button
                  onClick={() => copy(`${created.email} / ${created.password}`, "cred")}
                  className="mt-2 rounded-lg border border-emerald-300 bg-white px-2 py-1 font-semibold"
                >
                  {copied === "cred" ? "Скопировано" : "Скопировать"}
                </button>
              </div>
            )}
          </div>

          {/* 3. из уже созданных */}
          <div className="mt-3 rounded-card border border-hairline p-3">
            <p className="text-sm font-semibold">Из существующих</p>
            <div className="mt-2 max-h-56 space-y-1 overflow-auto">
              {allStudents
                .filter((s) => !members.has(s.id))
                .map((s) => {
                  const on = selected.includes(s.id);
                  return (
                    <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-card px-2 py-2 hover:bg-brand-soft/30">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          setSelected((prev) =>
                            on ? prev.filter((x) => x !== s.id) : [...prev, s.id],
                          )
                        }
                      />
                      <span className="flex-1">{s.name}</span>
                      <span className="text-xs text-ink-soft">{s.email || s.entryCode}</span>
                    </label>
                  );
                })}
              {allStudents.filter((s) => !members.has(s.id)).length === 0 && (
                <p className="py-3 text-center text-sm text-ink-soft">Все ученики уже в классе.</p>
              )}
            </div>
            <button
              disabled={busy || selected.length === 0}
              onClick={addStudents}
              className="mt-3 w-full rounded-card bg-brand px-4 py-2.5 font-semibold text-white disabled:opacity-50"
            >
              Добавить выбранных ({selected.length})
            </button>
          </div>
        </Modal>
      )}

      {pinOpen && (
        <Modal title="Закрепить урок" onClose={() => setPinOpen(false)}>
          <div className="max-h-96 space-y-1 overflow-auto">
            {lessonTrees.map((tree) => {
              const roots = tree.modules.filter((m) => !m.parentId);
              const count = roots.reduce((n, m) => n + m.lessons.length, 0);
              if (!count) return null;
              const open = openCourses.has(tree.id);
              return (
                <div key={tree.id} className="rounded-card border border-hairline">
                  <button
                    onClick={() =>
                      setOpenCourses((prev) => {
                        const next = new Set(prev);
                        if (next.has(tree.id)) next.delete(tree.id); else next.add(tree.id);
                        return next;
                      })
                    }
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
                  >
                    {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <BookOpen size={16} className="text-brand-strong" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{tree.title}</span>
                    <span className="shrink-0 text-xs text-ink-soft">{count} уроков</span>
                  </button>
                  {open && (
                    <div className="border-t border-hairline px-2 py-1">
                      {roots.map((m) => {
                        const published = m.lessons;
                        if (!published.length) return null;
                        const mOpen = openModules.has(m.id);
                        return (
                          <div key={m.id}>
                            <button
                              onClick={() =>
                                setOpenModules((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(m.id)) next.delete(m.id); else next.add(m.id);
                                  return next;
                                })
                              }
                              className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-page"
                            >
                              {mOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              <span className="min-w-0 flex-1 truncate">{m.title}</span>
                              <span className="shrink-0 text-xs text-ink-soft">{published.length}</span>
                            </button>
                            {mOpen && (
                              <div className="pb-1 pl-6">
                                {published.map((l) => (
                                  <button
                                    key={l.id}
                                    onClick={() => pin(l.id)}
                                    disabled={busy}
                                    className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-brand-soft/30"
                                  >
                                    <span className="min-w-0 truncate">{l.title}</span>
                                    {l.id === c.pinnedLessonId && <Check size={15} className="shrink-0 text-brand-strong" />}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {lessonTrees.length === 0 && <p className="py-4 text-center text-sm text-ink-soft">Нет уроков.</p>}
          </div>
        </Modal>
      )}

      {stats && (
        <Modal title="Статистика класса" onClose={() => setStats(null)}>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-card bg-page p-3"><span className="text-ink-soft">Учеников</span><p className="text-xl font-bold">{stats.students}</p></div>
            <div className="rounded-card bg-page p-3"><span className="text-ink-soft">Ответов</span><p className="text-xl font-bold">{stats.submissions}</p></div>
            <div className="rounded-card bg-page p-3"><span className="text-ink-soft">Верно</span><p className="text-xl font-bold text-emerald-700">{stats.ok}</p></div>
            <div className="rounded-card bg-page p-3"><span className="text-ink-soft">На проверке</span><p className="text-xl font-bold text-amber-700">{stats.pending}</p></div>
            <div className="rounded-card bg-page p-3"><span className="text-ink-soft">ДЗ ждут проверки</span><p className="text-xl font-bold">{stats.homeworkWait}</p></div>
            <div className="rounded-card bg-page p-3"><span className="text-ink-soft">ДЗ выполнено</span><p className="text-xl font-bold">{stats.homeworkDone}</p></div>
          </div>
          <div className="mt-4 max-h-64 divide-y divide-hairline overflow-auto">
            {stats.perStudent.map((s) => (
              <div key={s.studentId} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="truncate font-medium">{s.name}</span>
                <span className="shrink-0 text-ink-soft">
                  {s.ok}/{s.submissions} · ДЗ: {hwStatus(s.homework as ClassHomework["status"])}
                </span>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function hwStatus(status: ClassHomework["status"]) {
  switch (status) {
    case "assigned": return "не выполнено";
    case "submitted": return "ожидает проверки";
    case "revision": return "на доработку";
    case "done": return "выполнено";
  }
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold">{title}</h3>
          <button onClick={onClose} className="rounded p-1 hover:bg-page"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
