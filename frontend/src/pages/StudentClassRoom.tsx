// Комната класса глазами ученика: закреплённый урок, ответы и указатель.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import ExpiredLink from "../components/student/ExpiredLink";
import { connectClass, type ClassSocket } from "../events";
import { dropSubmissions, mergeSubmission } from "../lib/submissions";
import type { ClassRoomData } from "../types";
import RoomView from "../components/classroom/RoomView";
import LessonPicker from "../components/classroom/LessonPicker";
import { mergeRoomData } from "../lib/roomSync";
import { roomPresence } from "../lib/roomPresence";
import { ANNOTATION_SEND_EVENT, receiveAnnotation, setAnnotationSender } from "../lib/annotationSync";

export default function StudentClassRoom() {
  const { token, id } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState<ClassRoomData | null>(null);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [blockReset, setBlockReset] = useState<Record<number, number>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const [flashKind, setFlashKind] = useState<"pointer" | "attention" | null>(null);
  const [attentionNotice, setAttentionNotice] = useState(false);
  const [followSignal, setFollowSignal] = useState<{ sectionIndex: number; seq: number } | null>(null);
  const [finishSignal, setFinishSignal] = useState<{ rating: number; finishedAt: string; seq: number } | null>(null);
  const [timerSignal, setTimerSignal] = useState<{ seconds: number; running: boolean; state?: string; seq: number } | null>(null);
  // ученик может открыть другой прикреплённый урок
  const [pickerOpen, setPickerOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [openLesson, setOpenLesson] = useState<number | null>(null);
  const openLessonRef = useRef<number | null>(null);
  openLessonRef.current = openLesson;
  const timer = useRef<number | null>(null);
  const attentionTimer = useRef<number | null>(null);
  const socket = useRef<ClassSocket | null>(null);

  // присутствие: вход, пульс и выход (с учётом нескольких вкладок)
  useEffect(() => {
    return roomPresence(
      "student",
      `${token}-${id}`,
      (client) => api.post(`/api/s/${token}/classes/${id}/enter?client=${encodeURIComponent(client)}`).catch(() => {}),
      (client) => api.post(`/api/s/${token}/classes/${id}/leave?client=${encodeURIComponent(client)}`).catch(() => {}),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  const load = () => {
    const lid = openLessonRef.current;
    const url = lid
      ? `/api/s/${token}/classes/${id}/room?lesson=${lid}`
      : `/api/s/${token}/classes/${id}/room`;
    return api
      .get<ClassRoomData>(url)
      .then((d) => setData((prev) => mergeRoomData(prev, d)))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setExpired(true);
        else setError(e.message);
      });
  };

  // Периодическая сверка с сервером: страховка от потерянных WS-кадров,
  // иначе у ролей расходятся точки и значения.
  useEffect(() => {
    const t = window.setInterval(() => { load(); }, 10000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  useEffect(() => {
    // открыли комнату — «в классе»; ушли со страницы — «вышел»
    load();
    socket.current = connectClass(`/api/s/${token}/classes/${id}/ws?room=1`, (type, msg) => {
      if (type === "annotation") { receiveAnnotation(msg); return; }
      if (type === "draft") { window.dispatchEvent(new CustomEvent("vvlab:draft", { detail: msg })); return; }
      if (type === "pointer" || type === "attention") {
        const targetId = typeof msg.targetId === "string" ? msg.targetId : "";
        if (!targetId) return;
        setFlash(`${targetId}#${Date.now()}`);
        setFlashKind(type);
    // Тосты — только у «Внимания»: указка просто подсвечивает
        // объект и прокручивает к нему, без уведомления.
        if (type === "attention") {
          setAttentionNotice(true);
          if (attentionTimer.current) window.clearTimeout(attentionTimer.current);
          attentionTimer.current = window.setTimeout(() => setAttentionNotice(false), 5000);
        }
        if (timer.current) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setFlash(null), 1900);
      } else if (type === "lesson-finished") {
        setFinishSignal({ rating: Number(msg.rating ?? 0), finishedAt: String(msg.finishedAt ?? ""), seq: Date.now() });
      } else if (type === "lesson-unfinished") {
        setFinishSignal({ rating: 0, finishedAt: "", seq: Date.now() });
      } else if (type === "follow") {
        // «За мной»: если учитель в домашке — открываем домашку, иначе раздел урока
        if (msg.tab === "homework") {
          const lid = Number(msg.lessonId ?? 0);
          nav(`/s/${token}/classes/${id}/homework${lid ? `?lesson=${lid}` : ""}`);
          return;
        }
        setFollowSignal({ sectionIndex: Number(msg.sectionIndex ?? 0), seq: Date.now() });
      } else if (type === "homework" || type === "comment") {
        load();
      } else if (type === "submission") {
        // эхо своего/чужого ответа — точки и ответ без перезагрузки (второе окно/устройство)
        const blockId = Number(msg.blockId);
        const studentId = Number(msg.studentId);
        setData((prev) => prev && {
          ...prev,
          submissions: mergeSubmission(prev.submissions, {
            blockId,
            studentId,
            attempt: Number(msg.attempt ?? 0),
            status: String(msg.status ?? ""),
            answer: msg.answer,
            fieldResults: msg.fieldResults as boolean[] | null | undefined,
            isTeacher: msg.isTeacher === true,
            focusField: typeof msg.focusField === "number" ? msg.focusField : null,
          }),
        });
      } else if (type === "comments-reset") {
        // сброс ответов: комментарии и синяя точка уходят одновременно с точками
        const blockId = Number(msg.blockId);
        setData((prev) => (prev ? { ...prev, comments: prev.comments.filter((c) => c.blockId !== blockId) } : prev));
      } else if (type === "submission-reset") {
        const blockId = Number(msg.blockId);
        const studentId = msg.studentId === undefined ? undefined : Number(msg.studentId);
        setData((prev) => prev && {
          ...prev,
          submissions: dropSubmissions(prev.submissions, blockId, studentId),
        });
        // пересоздаём только это упражнение, остальные (с аудио) не трогаем
        setBlockReset((m) => ({ ...m, [blockId]: Date.now() }));
      } else if (type === "presence") {
        if (msg.teacher === true) {
          const inRoom = msg.inRoom === true;
          setData((prev) => (prev ? { ...prev, class: { ...prev.class, teacherInRoom: inRoom } } : prev));
          return;
        }
        const sid = Number(msg.studentId);
        const inRoom = msg.inRoom === true;
        setData((prev) =>
          prev
            ? { ...prev, students: prev.students.map((s) => (s.studentId === sid ? { ...s, inRoom } : s)) }
            : prev,
        );
      } else if (type === "comment" || type === "blocks" || type === "pin") {
        // pin — учитель закрепил другой урок: комната переезжает без перезагрузки,
        // ученик возвращается к уроку класса
        if (type === "pin") {
          setOpenLesson(null);
          openLessonRef.current = null;
          setSwitching(true);
          void load().finally(() => setSwitching(false));
          return;
        }
        load();
      } else if (type === "timer") {
        const seconds = Number(msg.seconds ?? 0);
        const running = msg.running === true;
        const state = typeof msg.state === "string" ? msg.state : running ? "running" : "idle";
        setTimerSignal({ seconds, running, state, seq: Date.now() });
      }
    });
    setAnnotationSender((msg) => socket.current?.send(msg));
    const onAnnotationSend = (event: Event) => socket.current?.send((event as CustomEvent).detail);
    window.addEventListener(ANNOTATION_SEND_EVENT, onAnnotationSend);
    return () => {
      setAnnotationSender(null);
      window.removeEventListener(ANNOTATION_SEND_EVENT, onAnnotationSend);
      // вышли из комнаты — сразу говорим серверу, учитель видит это на шапке
      socket.current?.close();
      if (timer.current) window.clearTimeout(timer.current);
      if (attentionTimer.current) window.clearTimeout(attentionTimer.current);
    };
  }, [id, token]);

  if (expired) return <ExpiredLink />;

  if (!data) {
    return <div className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-soft">{error || "Загружаем класс…"}</div>;
  }

  return (
    <>
      {switching && (
        <div className="fixed left-1/2 top-20 z-[500] flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white shadow-xl">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          Учитель переключил урок — загружаем…
        </div>
      )}
      <RoomView
        role="student"
        socket={socket.current}
        data={data}
        onOpenPicker={() => setPickerOpen(true)}
        token={token}
        flashBlock={flash}
        flashKind={flashKind}
        onRefresh={load}
        blockReset={blockReset}
        timerSignal={timerSignal}
        followSignal={followSignal}
        finishSignal={finishSignal}
      />
      {pickerOpen && (
        <LessonPicker
          role="student"
          token={token}
          classId={id}
          attachedIds={data.attachedLessonIds ?? []}
          currentLessonId={data.lesson?.id}
          studentsCount={data.students.length}
          onPick={(lessonId) => {
            setPickerOpen(false);
            setOpenLesson(lessonId);
            openLessonRef.current = lessonId;
            load();
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {attentionNotice && (
        <div className="fixed bottom-4 left-4 z-[600] w-72 rounded-xl bg-ink p-4 text-sm text-white shadow-2xl">
          <button
            onClick={() => setAttentionNotice(false)}
            className="float-right text-lg leading-none text-white/60"
            title="Закрыть"
          >
            ×
          </button>
          <p className="font-bold">{flashKind === "attention" ? "Внимание на упражнение" : "Учитель показывает упражнение"}</p>
          <p className="mt-1 text-white/70">Смотрите на выделенный элемент</p>
        </div>
      )}
    </>
  );
}
