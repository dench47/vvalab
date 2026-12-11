// Комната класса глазами учителя.
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../../api";
import { connectClass, type ClassSocket } from "../../events";
import { dropSubmissions, mergeSubmission } from "../../lib/submissions";
import { mergeRoomData } from "../../lib/roomSync";
import { ANNOTATION_SEND_EVENT, receiveAnnotation, setAnnotationSender } from "../../lib/annotationSync";
import { roomPresence } from "../../lib/roomPresence";
import type { ClassRoomData } from "../../types";
import { useMe } from "./Layout";
import RoomView, { TeacherHintContext } from "../../components/classroom/RoomView";
import LessonPicker from "../../components/classroom/LessonPicker";

export default function TeacherClassRoom({ initialTab = "lesson" }: { initialTab?: "lesson" | "homework" }) {
  const { id } = useParams();
  const nav = useNavigate();
  const me = useMe();
  const [data, setData] = useState<ClassRoomData | null>(null);
  const [error, setError] = useState("");
  const [pointerMode, setPointerMode] = useState(false);
  // метки сброса по упражнению: чиним только его, остальные не пересоздаются
  const [blockReset, setBlockReset] = useState<Record<number, number>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const [flashKind, setFlashKind] = useState<"pointer" | "attention" | null>(null);
  const [pointerNotice, setPointerNotice] = useState("");
  const flashTimer = useRef<number | null>(null);
  const [timerSignal, setTimerSignal] = useState<{ seconds: number; running: boolean; state?: string; seq: number } | null>(null);
  const socket = useRef<ClassSocket | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // урок выбран учителем, но не закреплён: он видит предпросмотр, ученик — нет
  const [previewLesson, setPreviewLesson] = useState<number | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const previewLessonRef = useRef<number | null>(null);
  previewLessonRef.current = previewLesson;
  const pickerAutoOpened = useRef(false);

  const load = () => {
    const lid = previewLessonRef.current;
    const url = lid ? `/api/classes/${id}/room?lesson=${lid}` : `/api/classes/${id}/room`;
    return api
      .get<ClassRoomData>(url)
      .then((d) => {
        // Поздний ответ старого урока не должен перебивать выбранный сейчас
        if (previewLessonRef.current !== lid) return;
        setData((prev) => mergeRoomData(prev, d));
      })
      .catch((e) => setError(e.message));
  };

  // Периодическая сверка с сервером: страховка от потерянных WS-кадров,
  // иначе у ролей расходятся точки и значения.
  useEffect(() => {
    const t = window.setInterval(() => { load(); }, 10000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // присутствие учителя — тот же механизм, что у ученика (учёт нескольких вкладок)
  useEffect(() => {
    return roomPresence(
      "teacher",
      String(id),
      (client) => api.post(`/api/classes/${id}/enter?client=${encodeURIComponent(client)}`).catch(() => {}),
      (client) => api.post(`/api/classes/${id}/leave?client=${encodeURIComponent(client)}`).catch(() => {}),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    load();
    socket.current = connectClass(`/api/classes/${id}/ws?room=1`, (type, msg) => {
      if (type === "annotation") { receiveAnnotation(msg); return; }
      if (type === "draft") { window.dispatchEvent(new CustomEvent("vvlab:draft", { detail: msg })); return; }
      if (type === "timer") {
        const seconds = Number(msg.seconds ?? 0);
        const running = msg.running === true;
        setTimerSignal({ seconds, running, seq: Date.now() });
        return;
      }
      if (type === "pointer" || type === "attention") {
        const target = String(msg.targetId ?? "");
        if (target) {
          setFlash(`${target}#${Date.now()}`);
          setFlashKind(type);
          setPointerNotice("Объект показан ученикам");
          window.setTimeout(() => setPointerNotice(""), 2200);
          if (flashTimer.current) window.clearTimeout(flashTimer.current);
          flashTimer.current = window.setTimeout(() => setFlash(null), 1900);
        }
        return;
      }
      if (type === "pointer-ack") {
        setPointerNotice(msg.delivered === false ? "В комнате нет учеников — не показано" : "Объект показан ученикам");
        window.setTimeout(() => setPointerNotice(""), 2200);
        return;
      }
      // ответ ученика — точечный патч вместо полного перезапроса комнаты:
      // открытая выпадашка, набранный текст и скролл не сбрасываются
      if (type === "submission") {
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
        return;
      }
      if (type === "comments-reset") {
        // сброс ответов: комментарии и синяя точка исчезают в тот же момент
        const blockId = Number(msg.blockId);
        setData((prev) => (prev ? { ...prev, comments: prev.comments.filter((c) => c.blockId !== blockId) } : prev));
        return;
      }
      if (type === "submission-reset") {
        const blockId = Number(msg.blockId);
        const studentId = msg.studentId === undefined ? undefined : Number(msg.studentId);
        setData((prev) => prev && {
          ...prev,
          submissions: dropSubmissions(prev.submissions, blockId, studentId),
        });
        setBlockReset((m) => ({ ...m, [blockId]: Date.now() }));
        return;
      }
      if (type === "homework" || type === "comment") {
        if (type === "homework") window.dispatchEvent(new CustomEvent("vvlab:homework-refresh"));
        load(); // сдано ДЗ / новый комментарий — сразу обновить комнату
        return;
      }
      if (type === "presence") {
        if (msg.teacher === true) {
          const inRoom = msg.inRoom === true;
          setData((prev) => (prev ? { ...prev, class: { ...prev.class, teacherInRoom: inRoom } } : prev));
          return;
        }
        // ученик зашёл/вышел — правим только его флаг, комнату не перезагружаем
        const sid = Number(msg.studentId);
        const inRoom = msg.inRoom === true;
        setData((prev) =>
          prev
            ? { ...prev, students: prev.students.map((s) => (s.studentId === sid ? { ...s, inRoom } : s)) }
            : prev,
        );
        return;
      }
      if (type === "comment" || type === "students" || type === "pin" || type === "blocks") {
        load();
      }
    });
    setAnnotationSender((msg) => socket.current?.send(msg));
    const onAnnotationSend = (event: Event) => socket.current?.send((event as CustomEvent).detail);
    window.addEventListener(ANNOTATION_SEND_EVENT, onAnnotationSend);
    return () => {
      setAnnotationSender(null);
      window.removeEventListener(ANNOTATION_SEND_EVENT, onAnnotationSend);
      socket.current?.close();
    };
  }, [id]);

  async function point(targetId: string) {
    if (!socket.current?.send({ type: "pointer", targetId })) {
      await api.post(`/api/classes/${id}/pointer`, { targetId });
    }
  }

  function attention(targetId: string) {
    socket.current?.send({ type: "attention", targetId });
  }

  function setTimer(seconds: number | null, state?: "idle" | "running" | "paused" | "finished") {
    const sec = seconds ?? 0;
    const st = state ?? (sec > 0 ? "running" : "idle");
    socket.current?.send({ type: "timer", seconds: sec, running: st === "running", state: st });
    setTimerSignal({ seconds: sec, running: st === "running", state: st, seq: Date.now() });
  }

  // «Другой урок»: закрепляем урок в классе, не выходя из комнаты; сервер
  // рассылает hub-событие "pin" — все участники перезагружают комнату.
  async function pickLesson(lessonId: number) {
    setPickerOpen(false);
    if (lessonId === data?.lesson?.id) {
      setPreviewLesson(null);
      previewLessonRef.current = null;
      return;
    }
    const prevPreview = previewLessonRef.current;
    setPreviewLesson(lessonId);
    previewLessonRef.current = lessonId;
    setPreviewLoading(true);
    let lastErr: unknown = null;
    // сеть бывает нестабильной (особенно из-за границы): 3 попытки, и только
    // потом честно говорим об ошибке и возвращаем прежний урок
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const d = await api.get<ClassRoomData>(`/api/classes/${id}/room?lesson=${lessonId}`);
        if (previewLessonRef.current !== lessonId) return;
        setData((prev) => mergeRoomData(prev, d));
        setError("");
        setPreviewLoading(false);
        return;
      } catch (e) {
        lastErr = e;
        await new Promise((r) => window.setTimeout(r, 600 * (attempt + 1)));
      }
    }
    // не открылось — не оставляем рассинхрон (выбрали 22, а на экране 20)
    previewLessonRef.current = prevPreview;
    setPreviewLesson(prevPreview ?? null);
    setPreviewLoading(false);
    setError(lastErr instanceof Error ? lastErr.message : "не удалось открыть урок");
    window.alert("Не удалось открыть урок — похоже, пропала связь. Попробуйте ещё раз.");
  }

  // «Закрепить»: урок становится уроком класса, ученики сразу его видят
  async function pinPreview() {
    const lid = previewLessonRef.current;
    if (!lid) {
      window.alert("Сначала выберите урок");
      return;
    }
    try {
      await api.post(`/api/classes/${id}/pin`, { lessonId: lid });
      setPreviewLesson(null);
      previewLessonRef.current = null;
      await load();
      // если закрепляли, находясь на вкладке домашки — возвращаемся в урок
      if (window.location.pathname.includes("/homework")) nav(`/t/classes/${id}/room`);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось закрепить урок");
    }
  }

  // нет закреплённого урока — сразу предлагаем выбор вместо пустого экрана
  useEffect(() => {
    if (data && !data.lesson && !pickerAutoOpened.current) {
      pickerAutoOpened.current = true;
      setPickerOpen(true);
    }
  }, [data]);

  if (!data) {
    return <div className="mx-auto max-w-3xl px-4 py-16 text-center text-ink-soft">{error || "Загружаем комнату…"}</div>;
  }

  return (
    <>
      <TeacherHintContext.Provider value={true}>
      <RoomView
        role="teacher"
        initialTab={initialTab}
        socket={socket.current}
        teacherProfile={{ id: me?.id, brandName: me?.brandName, email: me?.email }}
        data={data}
        pointerMode={pointerMode}
        setPointerMode={setPointerMode}
        onPoint={point}
        onAttention={attention}
        flashBlock={flash}
        flashKind={flashKind}
        onRefresh={load}
        blockReset={blockReset}
        onBlockReset={(blockId: number) => {
          setData((prev) => (prev ? { ...prev, submissions: dropSubmissions(prev.submissions, blockId) } : prev));
          setBlockReset((m) => ({ ...m, [blockId]: Date.now() }));
        }}
        onTimer={setTimer}
        timerSignal={timerSignal}
        onOpenPicker={() => setPickerOpen(true)}
        previewMode={previewLesson !== null}
        onBackToPicker={() => setPickerOpen(true)}
        onPinLesson={pinPreview}
        onFollow={(sectionIndex, tab, lessonId) => {
          socket.current?.send({ type: "follow", sectionIndex, tab, lessonId });
        }}
      />
      </TeacherHintContext.Provider>
      {pickerOpen && (
        <LessonPicker
          role="teacher"
          attachedIds={data?.attachedLessonIds ?? []}
          studentsCount={data?.students.length ?? 0}
          currentLessonId={data.lesson?.id}
          onPick={pickLesson}
          onClose={() => setPickerOpen(false)}
        />
      )}
      {previewLoading && (
        <div className="fixed inset-0 z-[650] grid place-items-center bg-white/70 backdrop-blur-[1px]">
          <div className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white shadow-xl">Загружаем урок…</div>
        </div>
      )}
      {pointerNotice && (
        <div className="fixed bottom-4 left-4 z-[600] rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white shadow-xl">
          {pointerNotice}
        </div>
      )}
    </>
  );
}
