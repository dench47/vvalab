// Проверка домашней работы: сначала упражнения и ответ ученика, только потом оценка.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, ChevronRight, MoreHorizontal, Pencil, Trash2, User } from "lucide-react";
import { api } from "../../api";
import { connectClass, type ClassSocket } from "../../events";
import ClassCallPanel from "../../components/classroom/ClassCallPanel";
import { TaskBody, TaskNumberContext, FieldAttemptsContext, FieldResultsContext } from "../../components/student/TaskViews";
import { numberBlocks } from "../../lib/numbering";
import { expandToExercises, exercisesOf, layoutRows } from "../../lib/exercises";
import ExerciseEditorDialog from "../../components/blocks/ExerciseEditorDialog";
import type { Block, ClassHomework, ClassRoomData, Submission } from "../../types";

const STATUS: Record<ClassHomework["status"], string> = {
  assigned: "не выполнено",
  submitted: "ожидает проверки",
  revision: "на доработку",
  done: "выполнено",
};

function answerLabel(answer: unknown): string {
  if (answer === null || answer === undefined) return "—";
  if (typeof answer === "string") return answer || "—";
  if (Array.isArray(answer)) return answer.map(answerLabel).join(", ");
  if (typeof answer === "object") {
    return Object.entries(answer as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${answerLabel(v)}`)
      .join("; ");
  }
  return String(answer);
}

export default function ClassHomeworkReview() {
  const { id, homeworkId } = useParams();
  const nav = useNavigate();
  const [room, setRoom] = useState<ClassRoomData | null>(null);
  const [homework, setHomework] = useState<ClassHomework[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [menuBlock, setMenuBlock] = useState<number | null>(null);
  // «Редактировать упражнение» — редактор этого блока, а не всего урока
  const [editBlock, setEditBlock] = useState<Block | null>(null);
  // сброс ответов: пересоздаём упражнение, чтобы локальные значения очистились
  const [resetAt, setResetAt] = useState<Record<number, number>>({});
  const [callSocket, setCallSocket] = useState<ClassSocket | null>(null);

  const load = async () => {
    const h = await api.get<ClassHomework[]>(`/api/classes/${id}/homework`);
    const cur = homeworkId
      ? h.find((x) => x.id === Number(homeworkId))
      : h.find((x) => x.status === "submitted") ?? h[0] ?? null;
    // Комната именно урока этой домашки: у класса может быть закреплён другой урок.
    const r = await api.get<ClassRoomData>(
      cur?.lessonId ? `/api/classes/${id}/room?lesson=${cur.lessonId}` : `/api/classes/${id}/room`,
    );
    setRoom(r);
    setHomework(h);
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
    const sock = connectClass(`/api/classes/${id}/ws`, (type, msg) => {
      if (type === "submission-reset") {
        const blockId = Number(msg.blockId);
        setResetAt((m) => ({ ...m, [blockId]: Date.now() }));
        load().catch(() => {});
        return;
      }
      if (type === "homework" || type === "comment" || type === "submission" || type === "comments-reset" || type === "blocks") {
        load().catch(() => {});
      }
    });
    setCallSocket(sock);
    return () => { setCallSocket(null); sock.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, homeworkId]);

  useEffect(() => {
    if (homeworkId) window.localStorage.setItem(`hw-seen-${homeworkId}`, "1");
  }, [homeworkId]);

  const current = useMemo(() => {
    if (homeworkId) return homework.find((h) => h.id === Number(homeworkId)) ?? null;
    return homework.find((h) => h.status === "submitted") ?? homework[0] ?? null;
  }, [homework, homeworkId]);

  // Набор блоков и раскладка — те же, что у ученика: блок получает в ДЗ всё
  // своё упражнение (условие + продолжение), а не только выбранные строки.
  const hwGroups = useMemo(() => {
    if (!room || !current) return [];
    const numbers = numberBlocks(room.blocks);
    const ids = new Set(expandToExercises(room.blocks, numbers, current.blockIds));
    const order = new Map((current.blockIds ?? []).map((id, i) => [id, i]));
    return exercisesOf(room.blocks, numbers)
      .filter((ex) => ex.blocks.some((b) => ids.has(b.id)))
      .sort((a, b) => {
        const ai = Math.min(...a.blocks.map((x) => order.get(x.id) ?? Number.MAX_SAFE_INTEGER));
        const bi = Math.min(...b.blocks.map((x) => order.get(x.id) ?? Number.MAX_SAFE_INTEGER));
        return ai - bi;
      });
  }, [room, current]);

  const blocks = useMemo(() => hwGroups.flatMap((ex) => ex.blocks), [hwGroups]);

  // Номера те же, что видит ученик в ДЗ: свой счётчик 1.N (§16.3).
  const hwIndex = useMemo(() => numberBlocks(blocks, { sections: false }), [blocks]);

  const submissions = (blockId: number): Submission[] => {
    if (!room || !current) return [];
    return room.submissions
      .filter((s) => s.blockId === blockId && s.studentId === current.studentId)
      .sort((a, b) => b.id - a.id);
  };

  // Учитель отвечает в той же тетради, что и ученик: через токен ученика,
  // чтобы попытки и отметки были ровно такими же, как у него.
  const pupil = room?.students.find((s) => s.studentId === current?.studentId) ?? null;
  async function answerAsStudent(block: Block, answer: unknown, focus?: number) {
    if (!pupil) return { status: "preview" } as { status: string };
    const res = await api.post<{ status: string }>(
      `/api/s/${pupil.token}/blocks/${block.id}/submit`,
      focus === undefined ? { answer } : { answer, focus },
    );
    await load();
    return res;
  }
  async function voiceAsStudent(block: Block, audio: Blob) {
    if (!pupil) return;
    const fd = new FormData();
    fd.append("audio", audio, "voice.webm");
    await api.upload(`/api/s/${pupil.token}/blocks/${block.id}/voice`, fd);
    await load();
  }

  async function removeBlock(blockId: number) {
    if (!current) return;
    const blockIds = current.blockIds.filter((id) => id !== blockId);
    await api.put(`/api/classes/${id}/homework/${current.studentId}`, {
      lessonId: current.lessonId,
      blockIds,
    });
    setMenuBlock(null);
    await load();
  }

  async function review(status: "revision" | "done" | "assigned") {
    if (!current) return;
    setBusy(true);
    try {
      await api.post(`/api/classes/${id}/homework/${current.id}/review`, { status });
      const rest = homework.filter((h) => h.id !== current.id && h.status === "submitted");
      if (rest.length) nav(`/t/classes/${id}/homework/${rest[0].id}`);
      else nav(`/t/classes/${id}/room`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить проверку");
    } finally {
      setBusy(false);
    }
  }

  const renderBlock = (b: Block) => {
    const latest = submissions(b.id);
    return (
      <section key={b.id} className="relative rounded-card border border-hairline bg-white p-4">
        <div className="absolute right-3 top-3 z-50">
          <button
            onClick={() => setMenuBlock((v) => (v === b.id ? null : b.id))}
            className="rounded-lg p-1.5 text-ink-soft hover:bg-page"
            title="Меню упражнения"
          >
            <MoreHorizontal size={18} />
          </button>
          {menuBlock === b.id && (
            <div className="absolute right-0 top-9 z-[100] w-56 overflow-hidden rounded-xl border border-hairline bg-white py-1 text-sm shadow-2xl">
              <button
                onClick={() => { setMenuBlock(null); setEditBlock(b); }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
              >
                <Pencil size={15} /> Редактировать упражнение
              </button>
              <button onClick={() => removeBlock(b.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50">
                <Trash2 size={15} /> Убрать из домашней работы
              </button>
            </div>
          )}
        </div>
        <TaskNumberContext.Provider value={hwIndex.get(b.id)}>
          <FieldResultsContext.Provider value={latest}>
            <FieldAttemptsContext.Provider value={b.maxAttempts ?? 3}>
              <TaskBody
                key={`revbody-${b.id}-${resetAt[b.id] ?? 0}`}
                block={b}
                teacher={false}
                showAnswers
                submitAsStudent
                submit={(answer, focus) => answerAsStudent(b, answer, focus)}
                uploadVoice={(audio) => voiceAsStudent(b, audio)}
                studentAnswer={latest[0]?.answer}
                teacherSubmissions={latest}
              />
            </FieldAttemptsContext.Provider>
          </FieldResultsContext.Provider>
        </TaskNumberContext.Provider>
        {latest[0] && !latest[0].answer && (
          <p className="mt-2 text-sm text-ink-soft">Ученик ещё не отвечал.</p>
        )}
      </section>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={`/t/classes/${id}/room`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
            <ArrowLeft size={15} /> В комнату
          </Link>
          <h1 className="mt-1 text-2xl font-bold">Домашняя работа</h1>
          {room?.lesson && <p className="text-sm text-ink-soft">{room.lesson.title}</p>}
        </div>
        <div className="flex items-center gap-3">
          <Link to={`/t/classes/${id}/room?hw=1`} className="rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong">
            Добавить упражнение
          </Link>
          <Link to={`/t/classes/${id}`} className="text-sm font-semibold text-brand-strong hover:underline">
            Класс
          </Link>
        </div>
      </div>

      {error && <p className="mt-4 rounded-card bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mt-5 grid gap-4">
        <div className="hidden lg:block">
          <ClassCallPanel role="teacher" socket={callSocket} lessonId={current?.lessonId} zoomUrl={room?.zoomUrl} />
        </div>
        <aside className="hidden h-fit rounded-card border border-hairline bg-white p-2">
          <p className="px-2 py-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Ученики</p>
          {homework.map((h) => (
            <Link
              key={h.id}
              to={`/t/classes/${id}/homework/${h.id}`}
              className={`flex items-center gap-2 rounded-xl px-2 py-2.5 text-sm ${
                current?.id === h.id ? "bg-brand-soft font-semibold text-brand-strong" : "hover:bg-page"
              }`}
            >
              <span className="grid h-7 w-7 place-items-center rounded-full bg-page text-xs font-bold">
                {h.studentName.trim()[0] || "У"}
              </span>
              <span className="min-w-0 flex-1 truncate">{h.studentName}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                h.status === "submitted" ? "bg-amber-100 text-amber-800" : "bg-page text-ink-soft"
              }`}>
                {h.status === "submitted" ? "!" : "✓"}
              </span>
              <ChevronRight size={13} className="text-ink-soft" />
            </Link>
          ))}
          {homework.length === 0 && <p className="p-3 text-sm text-ink-soft">Домашних работ нет.</p>}
        </aside>

        <main className="min-w-0">
          {!current ? (
            <div className="rounded-card border border-hairline bg-white p-10 text-center text-ink-soft">
              Выберите домашнюю работу.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-hairline bg-white p-4">
                <div className="flex items-center gap-2">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand-strong">
                    {current.studentName.trim()[0] || "У"}
                  </span>
                  <div>
                    <p className="font-semibold">{current.studentName}</p>
                    <p className="text-xs text-ink-soft">
                      {blocks.length} упражнений · {STATUS[current.status]}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-page px-2.5 py-1 text-xs text-ink-soft">
                  <User size={13} /> {current.submittedAt ? "работа сдана" : "не сдана"}
                </span>
              </div>

              {hwGroups.map((ex) => (
                <div key={ex.key} className="space-y-3">
                  {layoutRows(ex.blocks).map((row, ri) =>
                    "single" in row ? (
                      <div key={`${ex.key}-r${ri}`}>{renderBlock(row.single)}</div>
                    ) : (
                      <div key={`${ex.key}-r${ri}`} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                        <div className="space-y-3">{renderBlock(row.left)}</div>
                        <div className="space-y-3">{row.right.map(renderBlock)}</div>
                      </div>
                    ),
                  )}
                </div>
              ))}

              {blocks.length === 0 && (
                <div className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
                  В этой работе нет упражнений.
                </div>
              )}

              {current.status === "submitted" && (
                <>
                  <div className="rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
                    Домашнее задание выполнено и ожидает проверки учителем
                  </div>
                  <div className="sticky bottom-4 flex flex-wrap justify-end gap-2 rounded-card border border-hairline bg-white p-3 shadow-sm">
                    <button
                      disabled={busy}
                      onClick={() => review("revision")}
                      className="rounded-card border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 disabled:opacity-50"
                    >
                      Отправить на доработку
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => setFinishOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-card bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      <Check size={15} /> Завершить
                    </button>
                  </div>
                </>
              )}
              {current.status === "done" && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                  <span className="font-semibold">Домашняя работа завершена</span>
                  <button onClick={() => setStatusOpen(true)} className="rounded-card border border-emerald-300 bg-white px-3 py-1.5 text-sm font-semibold text-emerald-700">
                    Изменить статус
                  </button>
                </div>
              )}
              {finishOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setFinishOpen(false)}>
                  <div className="w-full max-w-sm rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
                    <h3 className="text-lg font-bold">Завершение домашней работы</h3>
                    <p className="mt-2 text-sm text-ink-soft">Отметить все упражнения как выполненные и завершить домашнюю работу?</p>
                    <div className="mt-4 flex justify-end gap-2">
                      <button onClick={() => setFinishOpen(false)} className="rounded-card border border-hairline px-4 py-2 text-sm font-semibold">Отмена</button>
                      <button
                        onClick={async () => { setFinishOpen(false); await review("done"); }}
                        className="rounded-card bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
                      >
                        Завершить
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {statusOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setStatusOpen(false)}>
                  <div className="w-full max-w-sm rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
                    <h3 className="text-lg font-bold">Изменение статуса дом. работы</h3>
                    <p className="mt-1 text-sm text-ink-soft">Какой статус установить для этого домашнего задания?</p>
                    <div className="mt-4 flex justify-end gap-2">
                      <button onClick={() => setStatusOpen(false)} className="rounded-card border border-hairline px-4 py-2 text-sm font-semibold">Отмена</button>
                      <button
                        onClick={async () => { setStatusOpen(false); await review("assigned"); }}
                        className="rounded-card border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800"
                      >
                        Не выполнено
                      </button>
                      <button
                        onClick={async () => { setStatusOpen(false); await review("revision"); }}
                        className="rounded-card border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800"
                      >
                        На доработку
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {editBlock && (
        <ExerciseEditorDialog
          block={editBlock}
          onClose={() => setEditBlock(null)}
          onSaved={() => {
            setEditBlock(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
