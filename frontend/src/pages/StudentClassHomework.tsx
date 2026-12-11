// Домашняя работа ученика внутри класса.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { flushSync } from "react-dom";
import { Check, RotateCcw, Send } from "lucide-react";
import { api, ApiError } from "../api";
import ExpiredLink from "../components/student/ExpiredLink";
import { connectClass, subscribeStudent, type ClassSocket } from "../events";
import { mergeRoomData } from "../lib/roomSync";
import { mergeSubmission, dropSubmissions } from "../lib/submissions";
import { roomPresence } from "../lib/roomPresence";
import { showPointerFlash } from "../lib/pointerFlash";
import type { Block, ClassHomework, ClassRoomData, Submission } from "../types";
import { numberBlocks } from "../lib/numbering";
import { expandToExercises, exercisesOf, layoutRows } from "../lib/exercises";
import TaskView, { BlindContext, TargetPrefix } from "../components/student/TaskViews";
import StudentRoomHeader from "../components/classroom/StudentRoomHeader";
import ClassCallPanel from "../components/classroom/ClassCallPanel";
import { BlockTimerGate, useBlockTimers } from "../components/BlockTimer";

export default function StudentClassHomework() {
  const { token, id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const nav = useNavigate();
  const [room, setRoom] = useState<ClassRoomData | null>(null);
  const [homework, setHomework] = useState<ClassHomework | null>(null);
  const [homeworkList, setHomeworkList] = useState<ClassHomework[]>([]);
  const [selectedHwId, setSelectedHwId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sharedDrafts, setSharedDrafts] = useState<Record<number, string>>({});
  const [resetAt, setResetAt] = useState<Record<number, number>>({});
  const [callSocket, setCallSocket] = useState<ClassSocket | null>(null);
  const [flashTarget, setFlashTarget] = useState<string | null>(null);
  const [flashKind, setFlashKind] = useState<"pointer" | "attention" | null>(null);
  const [attentionNotice, setAttentionNotice] = useState(false);
  const [tick, setTick] = useState(0);
  const hwStartSound = useRef(false);
  const hwEndSound = useRef(false);
  useEffect(() => {
    if (!homework?.timerStartedAt || !homework?.timerSeconds) return;
    const t = window.setInterval(() => setTick((v) => v + 1), 1000);
    return () => window.clearInterval(t);
  }, [homework?.timerStartedAt, homework?.timerSeconds]);
  const timerEndsAt = homework?.timerStartedAt ? new Date(homework.timerStartedAt).getTime() + (homework.timerSeconds ?? 0) * 1000 : 0;
  const timerLeft = timerEndsAt ? Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000)) : 0;
  const timerActive = !!homework?.timerStartedAt && (homework?.timerSeconds ?? 0) > 0;
  const timerExpired = timerActive && timerLeft <= 0;
  if (timerExpired && !hwEndSound.current) { hwEndSound.current = true; hwBeep("/sounds/notification3.mp3"); }
  function hwBeep(src: string) {
    try { void new Audio(src).play().catch(() => {}); } catch { /* звук не критичен */ }
  }
  async function startHomeworkTimer() {
    if (!homework) return;
    hwStartSound.current = true;
    hwBeep("/sounds/notification1.mp3");
    await api.post(`/api/s/${token}/classes/${id}/homework/${homework.id}/start-timer`);
    await load();
  }
  const draftTimersRef = useRef<Map<number, number>>(new Map());
  const initialHwId = Number(searchParams.get("hw")) || null;
  const selectedRef = useRef<number | null>(initialHwId);
  const initialLessonId = Number(searchParams.get("lesson")) || null;
  const roomCacheRef = useRef<Map<number, ClassRoomData>>(new Map());
  const socketRef = useRef<{ send: (msg: unknown) => boolean } | null>(null);
  const roomPromisesRef = useRef<Map<number, Promise<ClassRoomData>>>(new Map());
  const { starts: blockStarts, start: startBlockTimer } = useBlockTimers(token, id);

  // присутствие «в классе» — тот же механизм, что в комнате урока: шапка с
  // аватарами не должна пустеть при переходе в домашнюю работу
  useEffect(() => {
    if (!token || !id) return;
    return roomPresence(
      "student",
      `${token}-${id}`,
      (client) => { api.post(`/api/s/${token}/classes/${id}/enter?client=${encodeURIComponent(client)}`).catch(() => {}); },
      (client) => { api.post(`/api/s/${token}/classes/${id}/leave?client=${encodeURIComponent(client)}`).catch(() => {}); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  function fetchStudentRoom(lessonId: number): Promise<ClassRoomData> {
    const cached = roomCacheRef.current.get(lessonId);
    if (cached) return Promise.resolve(cached);
    const pending = roomPromisesRef.current.get(lessonId);
    if (pending) return pending;
    const req = api.get<ClassRoomData>(`/api/s/${token}/classes/${id}/room?lesson=${lessonId}`)
      .then((room) => {
        roomCacheRef.current.set(lessonId, room);
        return room;
      })
      .finally(() => roomPromisesRef.current.delete(lessonId));
    roomPromisesRef.current.set(lessonId, req);
    return req;
  }

  const load = async () => {
    try {
      const hw = await api.get<ClassHomework[]>(`/api/s/${token}/classes/${id}/homework`);
      const target = hw.find((h) => h.id === selectedRef.current) ?? hw.find((h) => h.lessonId === initialLessonId) ?? hw[0] ?? null;
      const cached = target ? roomCacheRef.current.get(target.lessonId) : null;
      if (cached) {
        setRoom((prev) => mergeRoomData(prev, cached));
        setLoading(false);
      }
      // при сверке берём свежую комнату с сервера, а не кэш: иначе сброс
      // ответов и чужие правки не доезжали до страницы ДЗ
      const freshLesson = target?.lessonId ?? 0;
      roomCacheRef.current.delete(freshLesson);
      roomPromisesRef.current.delete(freshLesson);
      const r = await fetchStudentRoom(freshLesson);
      roomCacheRef.current.set(freshLesson, r);
      setRoom((prev) => mergeRoomData(prev, r));
      setHomeworkList(hw);
      setHomework(target);
      setLoading(false);
      void api.get<{ blockId: number; answer: unknown }[]>(`/api/s/${token}/classes/${id}/homework/drafts`)
        .then((list) => {
          const next: Record<number, string> = {};
          for (const d of list) {
            const v = typeof d.answer === "string" ? d.answer : (d.answer as { text?: string } | null)?.text;
            if (typeof v === "string") next[d.blockId] = v;
          }
          setSharedDrafts((prev) => ({ ...next, ...prev }));
        })
        .catch(() => {});
      for (const item of hw) {
        if (item.lessonId === target?.lessonId) continue;
        void fetchStudentRoom(item.lessonId).catch(() => {});
      }
      if (target && selectedRef.current === null) {
        selectedRef.current = target.id;
        setSelectedHwId(target.id);
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setExpired(true);
      else setError(e instanceof Error ? e.message : "не удалось загрузить ДЗ");
      setLoading(false);
    }
  };

  async function openHomework(h: ClassHomework) {
    const cached = roomCacheRef.current.get(h.lessonId) ?? null;
    const sameRoom = room?.lesson?.id === h.lessonId;
    flushSync(() => {
      selectedRef.current = h.id;
      setSelectedHwId(h.id);
      setHomework(h);
      setConfirmOpen(false);
      if (!sameRoom) {
        if (cached) {
          setRoom(cached);
          setLoading(false);
        } else {
          setLoading(true);
          setRoom(null);
        }
      }
    });
    setSearchParams({ hw: String(h.id) });
    window.scrollTo({ top: 0, behavior: "auto" });
    if (sameRoom) return;
    if (cached) {
      void fetchStudentRoom(h.lessonId).then((room) => {
        if (selectedRef.current === h.id) setRoom((prev) => mergeRoomData(prev, room));
      }).catch(() => {});
      return;
    }
    try {
      const r = await fetchStudentRoom(h.lessonId);
      if (selectedRef.current === h.id) setRoom((prev) => mergeRoomData(prev, r));
    } catch {
      if (selectedRef.current === h.id) setRoom(null);
    } finally {
      if (selectedRef.current === h.id) setLoading(false);
    }
  }

  useEffect(() => {
    const wanted = Number(searchParams.get("hw")) || null;
    if (wanted && wanted !== selectedRef.current) {
      selectedRef.current = wanted;
      load().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!token || !id) return;
    const sock = connectClass(`/api/s/${token}/classes/${id}/ws`, (type, msg) => {
      if (type === "draft") {
        const d = msg as { blockId?: number; studentId?: number; answer?: unknown };
        const bid = Number(d.blockId ?? 0);
        if (bid && Number(d.studentId) === 0 && typeof d.answer === "string") {
          const plain = d.answer.replace(/<[^>]*>/g, "").trim();
          if (!plain) return; // пустой черновик не должен стирать текст
          setSharedDrafts((prev) => ({ ...prev, [bid]: d.answer as string }));
        }
        return;
      }
      if (type === "pointer" || type === "attention") {
        const target = String(msg.targetId ?? "");
        if (!target) return;
        setFlashTarget(`${target}#${Date.now()}`);
        setFlashKind(type);
        if (type === "attention") {
          setAttentionNotice(true);
          window.setTimeout(() => setAttentionNotice(false), 5000);
        }
        window.setTimeout(() => setFlashTarget(null), 1900);
        return;
      }
      // ответы и сброс прилетают мгновенно: правим room на месте, без F5
      if (type === "submission") {
        const blockId = Number(msg.blockId);
        const studentId = Number(msg.studentId);
        setRoom((prev) =>
          prev
            ? {
                ...prev,
                submissions: mergeSubmission(prev.submissions as Submission[], {
                  blockId,
                  studentId,
                  attempt: Number(msg.attempt ?? 0),
                  status: String(msg.status ?? ""),
                  answer: msg.answer,
                  fieldResults: msg.fieldResults as boolean[] | null | undefined,
                  isTeacher: msg.isTeacher === true,
                  focusField: typeof msg.focusField === "number" ? msg.focusField : null,
                }),
              }
            : prev,
        );
        return;
      }
      if (type === "submission-reset") {
        const blockId = Number(msg.blockId);
        setRoom((prev) => (prev ? { ...prev, submissions: dropSubmissions(prev.submissions as Submission[], blockId) } : prev));
        setSharedDrafts((prev) => {
          const next = { ...prev };
          delete next[blockId];
          return next;
        });
        // пересоздаём это упражнение — локальные значения (буквы, пары, эссе) чистятся
        setResetAt((m) => ({ ...m, [blockId]: Date.now() }));
        for (const [lid, r] of roomCacheRef.current) {
          if (r.blocks.some((b) => b.id === blockId)) roomCacheRef.current.delete(lid);
        }
        return;
      }
      if (type === "homework" || type === "comment" || type === "blocks") {
        roomCacheRef.current.clear();
        load().catch(() => {});
        return;
      }
      if (type === "follow") {
        if (msg.tab === "homework") {
          const lid = Number(msg.lessonId ?? 0);
          if (lid) {
            void api.get<ClassHomework[]>(`/api/s/${token}/classes/${id}/homework`).then((list) => {
              const target = list.find((h) => h.lessonId === lid);
              if (target) void openHomework(target);
              else load().catch(() => {});
            }).catch(() => {});
          } else load().catch(() => {});
          return;
        }
        const n = Number(msg.sectionIndex ?? 0);
        nav(`/s/${token}/classes/${id}/room${Number.isFinite(n) ? `?section=${n}` : ""}`);
      }
    });
    socketRef.current = sock;
    setCallSocket(sock);
    return () => {
      socketRef.current = null;
      setCallSocket(null);
      sock.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, id]);

  useEffect(() => {
    if (!flashTarget) return;
    return showPointerFlash(flashTarget.split("#")[0], flashKind === "attention" ? "attention" : "pointer");
  }, [flashTarget, flashKind]);

  // позиция «я в домашке» для кнопки «За мной» у учителя
  useEffect(() => {
    const lessonId = homework?.lessonId ?? room?.lesson?.id ?? 0;
    if (!lessonId) return;
    let tries = 0;
    // только из активной вкладки: фоновая не должна перебивать место ученика
    const sendPos = () => {
      if (document.visibilityState !== "visible") return true;
      return socketRef.current?.send({ type: "position", tab: "homework", sectionIndex: 0, lessonId }) ?? false;
    };
    sendPos();
    const retry = window.setInterval(() => {
      if (sendPos() || ++tries > 20) window.clearInterval(retry);
    }, 250);
    const heartbeat = window.setInterval(sendPos, 10000);
    const onVisible = () => { if (document.visibilityState === "visible") sendPos(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(retry);
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [homework?.lessonId, room?.lesson?.id]);

  useEffect(() => {
    load();
    // страховка от потерянных обновлений: пока страница открыта, сверяемся с сервером
    const timer = window.setInterval(() => { load().catch(() => {}); }, 10000);
    // но статус ДЗ меняет учитель — его правки прилетают событием, без перезагрузки
    const stop = token
      ? subscribeStudent(token, (kind) => {
          if (kind === "homework" || kind === "graded") load().catch(() => {});
        })
      : undefined;
    return () => {
      window.clearInterval(timer);
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  // Упражнение в ДЗ — это блок с номером и всё его продолжение без номера:
  // картинка-задание и вопросы под ней приходят вместе, как в учебнике.
  const lessonIndex = useMemo(() => (room ? numberBlocks(room.blocks) : new Map<number, string>()), [room]);
  const blocks = useMemo(() => {
    if (!room || !homework) return [];
    const ids = new Set(expandToExercises(room.blocks, lessonIndex, homework.blockIds));
    return room.blocks.filter((b) => ids.has(b.id));
  }, [room, homework, lessonIndex]);

  // Группы упражнений: картинка-задание и вопросы под ней — одно упражнение
  const hwGroups = useMemo(() => {
    if (!room || !homework) return [];
    const ids = new Set(expandToExercises(room.blocks, lessonIndex, homework.blockIds));
    const order = new Map((homework.blockIds ?? []).map((id, i) => [id, i]));
    return exercisesOf(room.blocks, lessonIndex)
      .filter((ex) => ex.blocks.some((b) => ids.has(b.id)))
      .sort((a, b) => {
        const ai = Math.min(...a.blocks.map((x) => order.get(x.id) ?? Number.MAX_SAFE_INTEGER));
        const bi = Math.min(...b.blocks.map((x) => order.get(x.id) ?? Number.MAX_SAFE_INTEGER));
        return ai - bi;
      });
  }, [room, homework, lessonIndex]);

  // Номера пересчитываются по фактическому порядку ДЗ, а не по позиции в уроке.
  const hwIndex = useMemo(() => numberBlocks(blocks, { sections: false }), [blocks]);

  async function submit(block: Block, answer: unknown, focus?: number) {
    const res = await api.post<{ status: string }>(
      `/api/s/${token}/blocks/${block.id}/submit`,
      focus === undefined ? { answer } : { answer, focus },
    );
    await load();
    return res;
  }

  async function sendHomework() {
    setBusy(true);
    try {
      if (!homework) return;
      await api.post(`/api/s/${token}/classes/${id}/homework/submit`, { homeworkId: homework.id });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось отправить");
    } finally {
      setBusy(false);
    }
  }

  if (!room || (homework && room.lesson?.id !== homework.lessonId)) {
    return <div className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-soft">{error || "Загружаем домашнюю работу…"}</div>;
  }

  const submitted = homework?.status === "submitted" || homework?.status === "done";

  if (expired) return <ExpiredLink />;

  const renderHomeworkBlock = (b: Block) => (
    <div key={`${b.id}-${resetAt[b.id] ?? 0}`} id={`ex-${b.id}-all`} data-target-id={`ex-${b.id}-all`}>
    <div data-target-id={`ex-${b.id}-block`}>
    <BlockTimerGate seconds={b.settings?.timeLimitSec ?? 0} startedAt={(b.settings?.timeLimitSec ?? 0) > 0 ? blockStarts[b.id] : undefined} onStart={() => void startBlockTimer(b.id)}>
    <TargetPrefix.Provider value={`ex-${b.id}`}>
    <TaskView
      block={b}
      submissions={(room.submissions as Submission[]).filter((s) => s.blockId === b.id)}
      submit={(answer, focus) => submit(b, answer, focus)}
      uploadVoice={async (audio) => {
        const fd = new FormData();
        fd.append("audio", audio, "voice.webm");
        await api.upload(`/api/s/${token}/blocks/${b.id}/voice`, fd);
        await load();
      }}
      index={hwIndex.get(b.id)}
      tone={homework?.status === "done" ? "done" : undefined}
      studentAnswer={b.type === "essay" ? sharedDrafts[b.id] : undefined}
      revealCorrect
      onDraft={(answer) => {
        socketRef.current?.send({ type: "draft", blockId: b.id, answer });
        const prev = draftTimersRef.current.get(b.id);
        if (prev) window.clearTimeout(prev);
        draftTimersRef.current.set(b.id, window.setTimeout(() => {
          void api.put(`/api/s/${token}/classes/${id}/homework/drafts/${b.id}`, { answer }).catch(() => {});
        }, 250));
      }}
    />
    </TargetPrefix.Provider>
    </BlockTimerGate>
    </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-page">
      {/* Шапка та же, что в комнате урока: при переходе в ДЗ она не меняется */}
      <StudentRoomHeader
        data={room}
        token={token}
        tab="homework"
        homeworkHref={`/s/${token}/classes/${id}/homework`}
        studentHw={homework}
        onLessonClick={() => nav(`/s/${token}/classes/${id}/room`)}
        onOpenPicker={() => nav(`/s/${token}/classes/${id}/room`)}
      />
      <div className="h-16" aria-hidden />

      {timerActive && (
        <div className={`fixed right-4 top-20 z-[120] flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold shadow-lg ${timerExpired ? "bg-red-600 text-white" : "bg-ink text-white"}`}>
          <span>⏳</span>
          {timerExpired ? "Время вышло" : `${Math.floor(timerLeft / 60)}:${String(timerLeft % 60).padStart(2, "0")}`}
        </div>
      )}
      {timerExpired && (
        <div className="fixed inset-x-0 bottom-0 z-[120] bg-red-600 px-4 py-3 text-center text-sm font-semibold text-white">
          Время на домашнюю работу закончилось. Отправь работу учителю.
        </div>
      )}

      <div className={`mx-auto grid w-full max-w-[1600px] gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px] ${timerActive && !homework?.timerStartedAt ? "pointer-events-none" : ""}`}>
      <main className="min-w-0 space-y-4">
        {!homework && (
          <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
            Учитель пока не добавил упражнения в домашнюю работу.
          </p>
        )}
        {homework?.status === "submitted" && (
          <p className="rounded-card border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Домашнее задание выполнено и ожидает проверки учителем.
          </p>
        )}
        {homework?.status === "revision" && (
          <p className="rounded-card border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            Учитель отправил это домашнее задание на доработку. Исправь ответы и отправь снова.
          </p>
        )}
        {homework?.status === "done" && (
          <p className="rounded-card border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            Учитель отметил это домашнее задание как выполненное.
          </p>
        )}

        {homework && (homework.timerSeconds ?? 0) > 0 && !homework.timerStartedAt && (
          <div className="rounded-card border border-sky-200 bg-gradient-to-b from-sky-50 to-white p-8 text-center shadow-sm">
            <p className="text-5xl">⏳</p>
            <h2 className="mt-4 text-2xl font-bold">Домашка на время</h2>
            <p className="mt-2 text-sm text-ink-soft">
              На выполнение отведено <b>{Math.round((homework.timerSeconds ?? 0) / 60)} мин</b>.
              Время пойдёт после нажатия «Начать»; до этого задания скрыты.
            </p>
            <button onClick={() => void startHomeworkTimer()} className="mt-6 w-full rounded-card bg-brand px-4 py-3.5 text-lg font-semibold text-white hover:bg-brand-strong">
              Начать
            </button>
          </div>
        )}
        {(() => {
          const hidden = !!homework && (homework.timerSeconds ?? 0) > 0 && !homework.timerStartedAt;
          if (hidden) return null;
          return (
            <>
        <BlindContext.Provider value={true}>
          {hwGroups.map((ex) => (
            <div key={ex.key} className="space-y-2">
              {layoutRows(ex.blocks).map((row, ri) =>
                "single" in row ? (
                  <div key={`${ex.key}-r${ri}`}>{renderHomeworkBlock(row.single)}</div>
                ) : (
                  <div key={`${ex.key}-r${ri}`} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                    <div className="space-y-2">{renderHomeworkBlock(row.left)}</div>
                    <div className="space-y-2">{row.right.map(renderHomeworkBlock)}</div>
                  </div>
                ),
              )}
            </div>
          ))}
        </BlindContext.Provider>
            </>
          );
        })()}

        {homework && !submitted && ((homework.timerSeconds ?? 0) === 0 || !!homework.timerStartedAt) && (
          <div className="rounded-card border border-hairline bg-white p-4">
            <p className="text-sm font-semibold">Завершение домашней работы</p>
            <p className="mt-1 text-xs text-ink-soft">
              Если вы завершили выполнение этого домашнего задания, отправьте его на проверку вашему учителю.
            </p>
            <button
              disabled={busy}
              onClick={() => setConfirmOpen(true)}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-card bg-brand px-4 py-3 font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
            >
              <Send size={16} /> Отправить на проверку
            </button>
          </div>
        )}
        {confirmOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setConfirmOpen(false)}>
            <div className="w-full max-w-sm rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-bold">Отправка на проверку</h3>
              <p className="mt-2 text-sm text-ink-soft">Отправить это домашнее задание на проверку вашему учителю?</p>
              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => setConfirmOpen(false)} className="rounded-card border border-hairline px-4 py-2 text-sm font-semibold">
                  Отмена
                </button>
                <button
                  onClick={async () => {
                    setConfirmOpen(false);
                    await sendHomework();
                  }}
                  className="rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white"
                >
                  Отправить
                </button>
              </div>
            </div>
          </div>
        )}
        {error && <p className="rounded-card bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {attentionNotice && (
          <div className="fixed bottom-4 left-4 z-[600] w-72 rounded-xl bg-ink p-4 text-sm text-white shadow-2xl">
            <p className="font-bold">{flashKind === "attention" ? "Внимание на упражнение" : "Учитель показывает упражнение"}</p>
            <p className="mt-1 text-white/70">Смотрите на выделенный элемент</p>
          </div>
        )}
      </main>
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <ClassCallPanel role="student" socket={callSocket} lessonId={homework?.lessonId} zoomUrl={room?.zoomUrl} />
        <div className="rounded-card border border-hairline bg-white p-3">
          <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Домашняя работа</p>
          <div className="space-y-1">
            {homeworkList.map((h) => (
              <button
                key={h.id}
                onClick={() => openHomework(h)}
                className={`flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left ${homework?.id === h.id ? "bg-brand-soft/40" : "hover:bg-page"}`}
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-100 text-sm font-bold text-sky-600">
                  {(h.studentName || "?").slice(0, 1).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-semibold text-sky-500">
                    {h.lessonId === room?.lesson?.id ? "По текущему уроку" : "По уроку"}
                  </span>
                  <span className="block truncate text-sm font-semibold">{h.lessonTitle || ""}</span>
                </span>
                {h.status === "submitted" && <span className="shrink-0 text-lg leading-none">⏳</span>}
                {h.status === "revision" && <RotateCcw size={16} className="shrink-0 text-red-400" />}
                {h.status === "done" && <Check size={16} className="shrink-0 text-emerald-500" />}
              </button>
            ))}
            {homeworkList.length === 0 && <p className="p-2 text-sm text-ink-soft">Домашних работ нет.</p>}
          </div>
        </div>
      </aside>
      </div>
    </div>
  );
}

