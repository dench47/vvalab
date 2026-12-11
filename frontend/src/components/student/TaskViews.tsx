// Зона ученика: рендер блоков по шаблонам + сбор ответа.
// Форматы ответов совпадают с backend/internal/check/check.go.
// Режим teacher используется в кабинете: тот же живой интерактив, но без
// отправки ответов и с подсказками верных ответов (наведение / «показать все»).
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type {
  AudioPayload,
  Block,
  ClozeAnswer,
  ClozePayload,
  ColumnsAnswer,
  ColumnsPayload,
  DragWordImageAnswer,
  DragWordImagePayload,
  EmbedPayload,
  EnterWordImageAnswer,
  EnterWordImagePayload,
  EssayPayload,
  GalleryPayload,
  GifPayload,
  LinkPayload,
  MatchAnswer,
  MatchPayload,
  OrderAnswer,
  OrderPayload,
  SelectWordImageAnswer,
  SelectWordImagePayload,
  Submission,
  TestAnswer,
  TestPayload,
  TextPayload,
  TrueFalseAnswer,
  TrueFalsePayload,
  UnscrambleAnswer,
  UnscramblePayload,
  VideoPayload,
  VoicePayload,
  WordBankAnswer,
  WordBankPayload,
  WordlistPayload,
} from "../../types";
import Html, { htmlToText } from "../Html";
import RichTextEditor from "../blocks/RichTextEditor";
import { GAP } from "../blocks/payloads";
import { videoEmbed } from "../blocks/media";
import VoiceRecorder from "./VoiceRecorder";
import ImageAnnotator from "./ImageAnnotator";
import AudioPlayer from "./AudioPlayer";
import { EyeOff, Info, Pause, Play, Square, StickyNote, Volume2, Mic } from "lucide-react";

export type SubmitResult = { status: string; ok?: boolean; correct?: unknown; fields?: boolean[] };

// Адресация объектов указки: ex-<blockId>-<role>[-<n>].
export const TargetPrefix = createContext<string>("");

export function useTargetId() {
  const prefix = useContext(TargetPrefix);
  return (role: string, key?: string | number) =>
    `${prefix ? `${prefix}-` : ""}${role}${key === undefined ? "" : `-${key}`}`;
}

function shuffle<T>(items: T[], seed: number): T[] {
  let s = seed || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const btn = "rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50";
const ghost = "rounded-full border border-hairline bg-white px-3 py-1.5 text-sm font-semibold hover:border-brand";
const inp = "rounded-lg border border-hairline px-3 py-1.5 text-sm focus:border-brand focus:outline-none";

export const FieldAttemptsContext = createContext(3);
export const FieldAttemptsUsedContext = createContext(0);
export const FieldResultsContext = createContext<Submission[]>([]);
// true, когда на экран смотрит учитель: подсказки верных ответов показываем даже
// в комнате (когда учитель отвечает за ученика) и в превью редактора.
export const TeacherHintContext = createContext(false);
// true — режим домашней работы у ученика: правильность не показываем, проверяет учитель.
export const BlindContext = createContext(false);
export const TaskNumberContext = createContext<number | string | undefined>(undefined);

// Комментарии к ответам по полям (поповер точек-попыток): ключ — targetId поля
// (например ex-123-gap-1). save есть только у учителя в комнате.
export type FieldComment = {
  id?: number;
  author: string;
  role?: "teacher" | "student";
  body: string;
  audioUrl?: string;
  audioSeconds?: number;
  createdAt?: string;
};

export const FieldCommentsContext = createContext<{
  get: (key: string) => FieldComment[];
  save?: (key: string, body: string, voice?: { url: string; seconds: number }) => Promise<void>;
  record?: (blob: Blob) => Promise<{ url: string; seconds: number }>;
} | null>(null);

// История ответов по одному полю: значения из всех отправок + верно/неверно.
export function fieldHistory(subs: Submission[], index: number): { value: string; ok?: boolean }[] {
  const out: { value: string; ok?: boolean }[] = [];
  for (const s of subs) {
    const arr = Array.isArray(s.answer) ? s.answer : [];
    const v = String(arr[index] ?? "").trim();
    // попытка засчитывается, когда ответ реально изменился (иначе на каждое
    // нажатие Enter/blur в истории появлялись одинаковые строки)
    if (v && v !== out[out.length - 1]?.value) out.push({ value: v, ok: s.fieldResults?.[index] });
  }
  return out;
}

export default function TaskView({
  block,
  index,
  submissions,
  submit,
  checkAnswer,
  uploadVoice,
  uploadPhoto,
  tone,
  revealCorrect = false,
  submitAsStudent = false,
  flat = false,
  teacher = false,
  showAnswers = false,
  studentAnswer,
  teacherSubmissions,
  onDraft,
}: {
  block: Block;
  index?: number | string;
  submissions: Submission[];
  submit: (answer: unknown, focus?: number) => Promise<SubmitResult>;
  checkAnswer?: (answer: unknown, opts?: { index?: number }) => Promise<{ ok?: boolean; fields?: boolean[]; correctColumn?: number }>;
  uploadVoice: (audio: Blob) => Promise<void>;
  uploadPhoto?: (text: string, photo: File) => Promise<void>;
  onNext?: () => void;
  // done — упражнение отмечено выполненным: карточка заливается зелёным (как у учителя)
  tone?: "done";
  // режим класса: тест показывает верный вариант после неверного ответа
  revealCorrect?: boolean;
  // submitAsStudent — учитель отвечает в комнате как ученик (попытки расходуются)
  submitAsStudent?: boolean;
  flat?: boolean;
  teacher?: boolean;
  showAnswers?: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
  onDraft?: (answer: unknown) => void;
}) {
  return (
    <FieldAttemptsContext.Provider value={block.maxAttempts ?? 3}>
      <FieldAttemptsUsedContext.Provider value={submissions.length}>
      <FieldResultsContext.Provider value={submissions}>
      <div className={flat ? "" : `rounded-card border p-4 ${tone === "done" ? "border-emerald-200 bg-[#e6fcf1]" : "border-hairline bg-white"}`}>
        <div>
          <TaskNumberContext.Provider value={index}>
            <TaskBody block={block} submit={submit} checkAnswer={checkAnswer} uploadVoice={uploadVoice} uploadPhoto={uploadPhoto} revealCorrect={revealCorrect} submitAsStudent={submitAsStudent} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} onDraft={onDraft} />
          </TaskNumberContext.Provider>
        </div>
      </div>
      </FieldResultsContext.Provider>
      </FieldAttemptsUsedContext.Provider>
    </FieldAttemptsContext.Provider>
  );
}

// TaskBody — содержимое упражнения без карточки-обёртки. Его использует и
// зона ученика, и живой просмотр в комнате урока (BlockCard).
export function TaskBody({
  block,
  submit,
  checkAnswer,
  uploadVoice,
  uploadPhoto,
  teacher = false,
  showAnswers = false,
  studentAnswer,
  teacherSubmissions,
  onDraft,
  revealCorrect = false,
  submitAsStudent = false,
  editorMode = false,
}: {
  block: Block;
  submit?: (answer: unknown, focus?: number) => Promise<SubmitResult>;
  checkAnswer?: (answer: unknown, opts?: { index?: number }) => Promise<{ ok?: boolean; fields?: boolean[]; correctColumn?: number }>;
  uploadVoice?: (audio: Blob) => Promise<void>;
  uploadPhoto?: (text: string, photo: File) => Promise<void>;
  teacher?: boolean;
  showAnswers?: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
  onDraft?: (answer: unknown) => void;
  // режим класса: тест показывает верный вариант после неверного ответа
  revealCorrect?: boolean;
  // submitAsStudent — клики учителя уходят как ответы выбранного ученика
  submitAsStudent?: boolean;
  // editorMode — предпросмотр в редакторе урока: поведение ученика, но с учительскими настройками (скрипт аудио)
  editorMode?: boolean;
}) {
  const noopSubmit = async (): Promise<SubmitResult> => ({ status: "preview" });
  const send = submit ?? noopSubmit;
  const noopVoice = async () => {};
  const answer = block.answer;
  switch (block.type) {
    case "text":
    case "article":
      return <Prose p={block.payload as TextPayload} />;
    case "note":
      return <Note p={block.payload as TextPayload} />;
    case "private_note":
      return teacher || editorMode ? <Note p={block.payload as TextPayload} privateNote /> : null;
    case "divider":
      return <hr className="my-2 border-hairline" />;
    case "image_stack":
    case "carousel":
      return <Gallery p={block.payload as GalleryPayload} />;
    case "gif":
      return <Gif p={block.payload as GifPayload} />;
    case "audio":
      return <Audio p={block.payload as AudioPayload} block={block} teacher={teacher || editorMode} />;
    case "video":
      return <Video p={block.payload as VideoPayload} />;
    case "link":
      return <LinkBlock p={block.payload as LinkPayload} />;
    case "embed":
      return <Embed p={block.payload as EmbedPayload} />;
    case "test":
      return <TestBlock p={block.payload as TestPayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} revealCorrect={revealCorrect} submitAsStudent={submitAsStudent} />;
    case "true_false":
      return <TrueFalse p={block.payload as TrueFalsePayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} revealCorrect={revealCorrect} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} />;
    case "cloze":
      return <Cloze p={block.payload as ClozePayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} />;
    case "word_bank":
      return <WordBank p={block.payload as WordBankPayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} />;
    case "sentence":
    case "text_order":
      return <Order p={block.payload as OrderPayload} answer={answer} submit={send} checkAnswer={checkAnswer} seed={block.id} teacher={teacher} preview={editorMode} showAnswers={showAnswers} studentAnswer={studentAnswer} />;
    case "match_words":
      return <Match p={block.payload as MatchPayload} answer={answer} submit={send} checkAnswer={checkAnswer} seed={block.id} teacher={teacher} preview={editorMode} showAnswers={showAnswers} studentAnswer={studentAnswer} />;
    case "columns":
      return <Columns p={block.payload as ColumnsPayload} answer={answer} submit={send} checkAnswer={checkAnswer} settings={block.settings} seed={block.id} teacher={teacher} preview={editorMode} showAnswers={showAnswers} studentAnswer={studentAnswer} />;
    case "wordlist":
      return <Wordlist p={block.payload as WordlistPayload} />;
    case "unscramble":
      return <Unscramble p={block.payload as UnscramblePayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} />;
    case "essay":
      return <Essay p={block.payload as EssayPayload} submit={send} teacher={teacher} blockId={block.id} studentAnswer={studentAnswer} onDraft={onDraft} />;
    case "voice":
      return <Voice p={block.payload as VoicePayload} uploadVoice={uploadVoice ?? noopVoice} teacher={teacher} teacherSubmissions={teacherSubmissions} />;
    case "drag_word_image":
      return <DragWordImage p={block.payload as DragWordImagePayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} />;
    case "enter_word_image":
      return <EnterWordImage p={block.payload as EnterWordImagePayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} />;
    case "select_word_image":
      return <SelectWordImage p={block.payload as SelectWordImagePayload} answer={answer} submit={send} teacher={teacher} showAnswers={showAnswers} studentAnswer={studentAnswer} teacherSubmissions={teacherSubmissions} />;
  }
}

/* ── общие куски ── */

function Heading({ text }: { text?: string }) {
  const tid = useTargetId();
  const number = useContext(TaskNumberContext);
  // Если номер задачи известен, он показывается отдельным бейджем.
  // Старый ручной номер в начале заголовка («2. Listen…») убираем,
  // иначе после перемещения упражнения он остаётся прежним.
  const shown = number !== undefined && text ? text.replace(/^\s*\d+[.)]\s*/, "") : text;
  return shown ? (
    <div data-target-id={tid("heading")} className="mb-3 whitespace-pre-wrap font-bold">
      {number !== undefined && <span className="mr-2 rounded bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{number}</span>}
      {" "}<Html html={shown} className="[&_p]:inline [&_div]:inline" />
    </div>
  ) : null;
}

// Плашку «Верно! / Пока неверно» не показываем никому — ни ученику, ни учителю,
// ни в комнате: проверяет и говорит результат только учитель голосом.
// Остаётся только нейтральное «ждёт проверки» для заданий с ручной проверкой.
function Verdict({ r, teacher }: { r: SubmitResult | null; teacher: boolean }) {
  if (!r || teacher) return null;
  if (r.status === "pending") {
    return <p className="mt-3 rounded-lg bg-page px-3 py-2 text-sm text-ink-soft">Ответ отправлен — ждёт проверки учителем.</p>;
  }
  if (r.status === "auto_ok") {
    return <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">✓ Верно!</p>;
  }
  if (r.status === "auto_fail") {
    return <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">✗ Пока неверно — попробуйте ещё.</p>;
  }
  return null;
}

function Result({ r }: { r: SubmitResult | null }) {
  if (!r) return null;
  if (r.status === "pending") return <p className="mt-3 rounded-lg bg-page px-3 py-2 text-sm text-ink-soft">Ответ отправлен — ждёт проверки учителем.</p>;
  return null;
}

function useSender(submit: (a: unknown, focus?: number) => Promise<SubmitResult>) {
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async (answer: unknown, focus?: number) => {
    setBusy(true);
    try {
      const r = await submit(answer, focus);
      setResult(r);
      return r;
    } finally {
      setBusy(false);
    }
  };
  return { result, busy, send };
}

// Автопроверка: без кнопки «Проверить», как только ответ собран целиком.
function useAutoSubmit(ready: boolean, value: unknown, send: (a: unknown) => Promise<SubmitResult>) {
  const last = useRef("");
  useEffect(() => {
    if (!ready) return;
    const key = JSON.stringify(value);
    if (!key || key === last.current) return;
    last.current = key;
    send(value).catch(() => {});
  }, [ready, value, send]);
}

// Подсказка учителю: наводит на пропуск/вариант и видит верный ответ.
function AnswerHint({ text, children, className = "" }: { text?: string; children: ReactNode; className?: string }) {
  const t = (text ?? "").trim();
  if (!t) return <>{children}</>;
  // className задаёт раскладку обёртки: block-контексты передают "block",
  // инлайновые (пропуски, слова) — ничего. Раньше inline-block конфликтовал
  // с "block", и у учителя упражнения вставали в строку — «сжатая» вёрстка.
  return (
    <span className={`group/ans relative ${className || "inline-block"}`}>
      {children}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition group-hover/ans:opacity-100">
        {t}
      </span>
    </span>
  );
}

function Reveal({ show, children, className = "" }: { show: boolean; children: ReactNode; className?: string }) {
  if (!show) return null;
  return (
    <span className={`ml-1 inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 ${className}`}>
      ✓ {children}
    </span>
  );
}

function TeacherNote({ children }: { children: ReactNode }) {
  return <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">{children}</p>;
}

// Шесть точек-«ручек» у поля ответа.
function Dots() {
  return (
    <span aria-hidden title="перетащить" className="ml-1 inline-grid shrink-0 grid-cols-2 gap-[2px] opacity-35">
      {Array.from({ length: 6 }).map((_, i) => (
        <span key={i} className="h-[2px] w-[2px] rounded-full bg-ink-soft" />
      ))}
    </span>
  );
}

function formatCommentDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const hm = d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `Сегодня в ${hm}`;
  return `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })} в ${hm}`;
}

function CommentAudio({ url, seconds }: { url: string; seconds?: number }) {
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const ref = useRef<HTMLAudioElement | null>(null);
  const total = seconds && seconds > 0 ? seconds : 0;
  const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <button
        type="button"
        onClick={() => {
          const a = ref.current;
          if (!a) return;
          if (playing) {
            a.pause();
            setPlaying(false);
          } else {
            a.play();
            setPlaying(true);
          }
        }}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#22b7e8] text-white hover:bg-[#199cc7]"
        title={playing ? "Пауза" : "Прослушать"}
      >
        {playing ? <Pause size={13} /> : <Play size={13} />}
      </button>
      <div className="flex-1">
        <div className="h-1 overflow-hidden rounded-full bg-hairline">
          <div className="h-full rounded-full bg-[#22b7e8]" style={{ width: total ? `${Math.min(100, (pos / total) * 100)}%` : "0%" }} />
        </div>
        <span className="text-[11px] text-ink-soft/70">{mmss(playing || pos > 0 ? pos : total)}</span>
      </div>
      <audio
        ref={ref}
        src={url}
        onTimeUpdate={(e) => setPos(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setPos(0);
        }}
        preload="metadata"
      />
    </div>
  );
}

export function AttemptDots({ max, used, state, states, total, vertical = false, correct, history, commentKey }: {
  max?: number;      // лимит попыток (0 = без ограничений)
  used: number;      // израсходовано попыток по этому пропуску
  state?: boolean;   // результат последней попытки (фолбэк, если нет states)
  states?: (boolean | undefined)[]; // результат каждой попытки, старые → новые
  total?: number;    // сколько вариантов у пропуска; точек = min(варианты, лимит)
  vertical?: boolean;
  correct?: string;  // popover: correct answer (teacher only)
  history?: { value: string; ok?: boolean }[]; // popover: student answers for this field
  commentKey?: string; // popover: comments key (targetId)
}) {
  const limit = max ?? 3;
  const comments = useContext(FieldCommentsContext);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const dotRef = useRef<HTMLButtonElement | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [busyAudio, setBusyAudio] = useState(false);
  const [audioError, setAudioError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  if (limit === 0) return <span className="text-[11px] font-semibold text-ink-soft" title="попытки не ограничены">∞</span>;
 // Точек столько же, сколько вариантов ответа, но не больше лимита
  // попыток (потолок), и не больше 10. Если вариантов нет (ввод текста, drag) —
  // рисуем по лимиту.
  const count = Math.min(total && total > 0 ? total : limit, limit, 10);
  // новые сверху, и не больше, чем разрешено попыток
  const answers = [...(history ?? [])].reverse().slice(0, limit);
  const saved = commentKey && comments ? comments.get(commentKey) : [];
  const canSave = !!(commentKey && comments?.save);

  async function startRecording() {
    setAudioError("");
    if (!comments?.record || !commentKey) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        const seconds = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 200) {
          setAudioError("Запись пустая — попробуйте ещё раз");
          return;
        }
        setBusyAudio(true);
        try {
          const voice = await comments!.record!(blob);
          voice.seconds = seconds;
          await comments!.save!(commentKey, draft.trim(), { url: voice.url, seconds });
          setDraft("");
        } catch {
          setAudioError("Не удалось отправить запись");
        } finally {
          setBusyAudio(false);
        }
      };
      startedAtRef.current = Date.now();
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
      setRecSeconds(0);
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setRecSeconds(Math.round((Date.now() - startedAtRef.current) / 1000));
      }, 500);
    } catch {
      setAudioError("Нет доступа к микрофону");
    }
  }

  function stopRecording() {
    setRecording(false);
    recorderRef.current?.stop();
  }

  async function saveComment() {
    if (!canSave || !draft.trim()) return;
    setSaving(true);
    try {
      await comments!.save!(commentKey!, draft.trim());
      setDraft("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <span className={`relative inline-flex items-center gap-1 ${vertical ? "flex-col" : ""}`}>
      <button
        ref={dotRef}
        type="button"
        onClick={() => {
          const r = dotRef.current?.getBoundingClientRect();
          if (r) {
            const width = 320;
            const left = Math.min(Math.max(8, r.right - width + 40), window.innerWidth - width - 8);
            const top = Math.min(r.bottom + 6, window.innerHeight - 260);
            setPos({ left, top });
          }
          setOpen((v) => !v);
        }}
        title={`Попытки: ${used} из ${limit}`}
        className={`flex items-center gap-1 ${vertical ? "flex-col" : ""} cursor-pointer rounded px-0.5 py-0.5 hover:bg-page`}
      >
        {Array.from({ length: count }).map((_, i) => {
          const n = count - i;              // 1 = нижняя точка (первая попытка)
          const spent = used >= n;
          // цвет точки — результат ИМЕННО этой попытки
          const mark = states?.[n - 1] ?? (n === used ? state : undefined);
          return (
            <span key={i} className={`h-[5px] w-[5px] rounded-full ${
              spent ? (mark === true ? "bg-emerald-500" : "bg-red-500") : "bg-ink-soft/25"
            }`} />
          );
        })}
      </button>

      {saved.length > 0 && (
        <span
          className="pointer-events-none absolute -right-1 -top-0.5 h-2 w-2 rounded-full border border-white bg-[#22b7e8]"
          title="Есть комментарий"
        />
      )}

      {open &&
        createPortal(
          <>
            <span className="fixed inset-0 z-[999]" onClick={() => setOpen(false)} />
            <div style={{ position: "fixed", left: pos?.left ?? 0, top: pos?.top ?? 0, width: 320, zIndex: 1000 }} className="max-h-[70vh] cursor-default overflow-y-auto rounded-[10px] border border-hairline bg-white p-3 text-left shadow-2xl">
              {correct !== undefined && (
                <>
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-ink-soft">Правильный ответ</span>
                    <span className="h-px flex-1 border-b border-dashed border-hairline" />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                    <span className="text-sm">{correct.trim() || "—"}</span>
                  </div>
                </>
              )}

              <div className="mt-4 flex items-center gap-2">
                <span className="text-[13px] font-semibold text-ink-soft">Ответы ученика</span>
                <span className="h-px flex-1 border-b border-dashed border-hairline" />
              </div>
              <div className="mt-2 space-y-1.5">
                {answers.length === 0 && <p className="text-sm text-ink-soft/70">Ответов ученика еще нет</p>}
                {answers.map((a, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${a.ok === true ? "bg-emerald-500" : a.ok === false ? "bg-red-500" : "bg-ink-soft/40"}`} />
                    <span className="text-sm">{a.value}</span>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center gap-2">
                <span className="text-[13px] font-semibold text-ink-soft">Комментарии</span>
                <span className="h-px flex-1 border-b border-dashed border-hairline" />
              </div>
              <div className="mt-2 space-y-3">
                {saved.map((c, i) => (
                  <div key={i} className="flex gap-2">
                    <span
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold ${
                        c.role === "student" ? "bg-[#d9f4ff] text-[#0e7490]" : "bg-[#ffe1d6] text-[#c2410c]"
                      }`}
                    >
                      {(c.author.trim()[0] || "У").toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold">{c.author}</p>
                      <p className="text-[11px] text-ink-soft/70">{formatCommentDate(c.createdAt)}</p>
                      {c.body && <p className="mt-1 whitespace-pre-wrap text-sm">{c.body}</p>}
                      {c.audioUrl && <CommentAudio url={c.audioUrl} seconds={c.audioSeconds} />}
                    </div>
                  </div>
                ))}
              </div>

              {canSave && (
                <div className="mt-2">
                  <div className="flex items-center gap-2 rounded-[8px] border border-hairline px-2 py-1.5">
                    <input
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveComment();
                      }}
                      placeholder={recording ? "Идёт запись…" : "Ваш комментарий…"}
                      className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-soft/60"
                    />
                    {recording ? (
                      <button
                        type="button"
                        onClick={stopRecording}
                        title="Остановить и отправить"
                        className="shrink-0 rounded-full bg-red-500 p-1.5 text-white"
                      >
                        <Square size={12} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={startRecording}
                        disabled={busyAudio}
                        title="Записать голосовой комментарий"
                        className="shrink-0 rounded-full p-1 text-ink-soft/70 hover:text-ink disabled:opacity-40"
                      >
                        <Mic size={16} />
                      </button>
                    )}
                  </div>
                  {recording && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-red-600">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> запись {recSeconds} с — нажмите ■ чтобы отправить
                    </p>
                  )}
                  {audioError && <p className="mt-1.5 text-xs text-red-600">{audioError}</p>}
                </div>
              )}
            </div>
          </>,
          document.body,
        )}
    </span>
  );
}
// Поповер точек-попыток: правильный ответ (учителю), ответы
// ученика по этому полю и комментарии. Открывается кликом по иконке списка.

/* ── контент ── */

function Prose({ p }: { p: TextPayload }) {
  return (
    <div>
      <Heading text={p.heading} />
      <Html html={p.body} className="block leading-7 [&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-0.5" />
    </div>
  );
}

// Плашка заметки: голубой фон, «i» слева,
// для private_note — перечёркнутый глаз справа.
function Note({ p, privateNote }: { p: TextPayload; privateNote?: boolean }) {
  const bodyText = String(p.body || "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  const duplicateHeading = !!p.heading && bodyText === p.heading.trim();
  return (
    <div className="my-1 rounded-[10px] bg-[#e8f6fd] px-4 py-3">
      <div className="flex items-start gap-3">
        <Info size={18} className="mt-0.5 shrink-0 text-[#3aa8c8]" />
        <div className="min-w-0 flex-1">
          <Heading text={p.heading} />
          {!duplicateHeading && <Html html={p.body} className="block whitespace-pre-wrap leading-7 text-ink" />}
        </div>
        {privateNote && <span title="Скрыто от ученика" className="mt-0.5 shrink-0 text-[#3aa8c8]"><EyeOff size={17} /></span>}
      </div>
    </div>
  );
}

function Gallery({ p }: { p: GalleryPayload }) {
  const items = p.items ?? [];
  const [i, setI] = useState(0);
  const [expanded, setExpanded] = useState(false);
 // Несколько картинок в одном упражнении скрыты за «Показать другие изображения»
  if (items.length > 1 && !expanded) {
    return (
      <div>
        <Heading text={p.heading} />
        <figure className="mb-2">
          <ImageAnnotator src={items[0].url} />
          {items[0].caption && <figcaption className="mt-1 text-center text-sm text-ink-soft"><Html html={items[0].caption} /></figcaption>}
        </figure>
        <button onClick={() => setExpanded(true)} className="mt-1 text-sm font-semibold text-brand-strong hover:underline">
          Показать другие изображения ({items.length - 1})
        </button>
      </div>
    );
  }
  if (items.length <= 1) {
    return (
      <div>
        <Heading text={p.heading} />
        {items.map((it, k) => (
          <figure key={k} className="mb-2">
            <ImageAnnotator src={it.url} />
            {it.caption && <figcaption className="mt-1 text-center text-sm text-ink-soft"><Html html={it.caption} /></figcaption>}
          </figure>
        ))}
      </div>
    );
  }
  return (
    <div>
      <Heading text={p.heading} />
      {items.map((it, k) => (
        <figure key={k} className="mb-3">
          <ImageAnnotator src={it.url} />
          {it.caption && <figcaption className="mt-1 text-center text-sm text-ink-soft"><Html html={it.caption} /></figcaption>}
        </figure>
      ))}
      <button onClick={() => setExpanded(false)} className="mt-1 text-sm font-semibold text-ink-soft hover:underline">
        Свернуть изображения
      </button>
    </div>
  );
}

function Gif({ p }: { p: GifPayload }) {
  return (
    <div>
      <Heading text={p.heading} />
      {(p.items ?? []).map((it, i) => <img loading="lazy" decoding="async" key={i} src={it.url} alt="" className="mb-2 w-full rounded-lg" />)}
    </div>
  );
}

function Audio({ p, block, teacher }: { p: AudioPayload; block: Block; teacher: boolean }) {
  const number = useContext(TaskNumberContext);
  return <AudioPlayer p={p} block={block} teacher={teacher} taskNumber={number} />;
}

function Video({ p }: { p: VideoPayload }) {
  const embed = videoEmbed(p.url);
  return (
    <div>
      <Heading text={p.heading} />
      {embed.kind === "iframe" ? (
        <iframe
          src={embed.src}
          title={p.label || "видео"}
          className="aspect-video w-full rounded-lg border border-hairline"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <video controls src={p.url} className="w-full rounded-lg" />
      )}
      <a href={p.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-brand-strong underline">
        {p.label || "открыть видео"}
      </a>
    </div>
  );
}

function LinkBlock({ p }: { p: LinkPayload }) {
  const label = String(p.label || "").trim();
  const labelIsButton = /перейти|открыть|ссылк|open|click/i.test(label);
  return (
    <div>
      <Heading text={p.heading} />
      <div className="rounded-[10px] border border-hairline bg-white px-4 py-4 text-center">
        {label && !labelIsButton && <div className="mb-2 text-sm font-medium text-ink"><Html html={label} /></div>}
        <a
          href={p.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
        >
          {labelIsButton ? label : "Перейти по ссылке"} ↗
        </a>
      </div>
    </div>
  );
}

function Embed({ p }: { p: EmbedPayload }) {
  return (
    <div>
      <Heading text={p.heading} />
      <iframe src={p.url} title={p.label || p.provider} className="h-[420px] w-full rounded-lg border border-hairline" allow="fullscreen" />
      <a href={p.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-brand-strong underline">открыть в новом окне</a>
    </div>
  );
}

/* ── задания ── */

function TestBlock({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
  teacherSubmissions,
  revealCorrect = false,
  submitAsStudent = false,
}: {
  p: TestPayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
  // revealCorrect — режим класса: после неверного ответа показываем верный вариант
  revealCorrect?: boolean;
  // submitAsStudent — клики учителя отправляются как ответы ученика
  submitAsStudent?: boolean;
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const [sel, setSel] = useState<number[][]>(() =>
    studentAnswer !== undefined && Array.isArray(studentAnswer)
      ? (studentAnswer as number[][]).map((x) => (Array.isArray(x) ? x : []))
      : p.questions.map(() => []),
  );
  const { result, send } = useSender(submit);
  // состав вопросов мог измениться после сохранения упражнения — выравниваем выборы
  useEffect(() => {
    setSel((prev) => {
      if (prev.length === p.questions.length) return prev;
      return p.questions.map((_, i) => (Array.isArray(prev[i]) ? prev[i] : []));
    });
  }, [p.questions.length]);
  const correct = ((answer as TestAnswer | undefined)?.correct ?? []) as number[][];
  const multiple = !!p.multiple;
  const fieldSubs = teacher ? (teacherSubmissions ?? []) : useContext(FieldResultsContext);
  // вопросы, по которым ответ уже отправлен из этого блока (для многотемных тестов)
  const [sent, setSent] = useState<Set<number>>(new Set());
  const lastAnswer = (): unknown[][] => {
    const last = fieldSubs[fieldSubs.length - 1] as { answer?: unknown } | undefined;
    const a = last?.answer;
    return Array.isArray(a) ? (a as unknown[][]).map((x) => (Array.isArray(x) ? x.map(Number) : [])) : [];
  };
  // результат первого ответа на вопрос: ищем первую отправку, где он был заполнен
  const firstResultFor = (qi: number): boolean | undefined => {
    for (const s of fieldSubs) {
      const a = (s as { answer?: unknown }).answer;
      const row = Array.isArray(a) ? (a as unknown[][])[qi] : undefined;
      if (Array.isArray(row) && row.length > 0) return s.fieldResults?.[qi];
    }
    return undefined;
  };
  const answered = (qi: number) =>
    sent.has(qi) || (Array.isArray(lastAnswer()[qi]) && (lastAnswer()[qi] as unknown[]).length > 0);
  const fieldOK = (qi: number) => firstResultFor(qi) === true;
  const toggle = (qi: number, oi: number) =>
    setSel((prev) => prev.map((x, i) => (i === qi ? ((x ?? []).includes(oi) ? (x ?? []).filter((v) => v !== oi) : [...(x ?? []), oi]) : x)));
  // по одному вопросу: как только вопрос заполнен — сразу отправляем и закрываем его.
  // для multiple (несколько верных в вопросе) ждём заполнения всех вопросов.
  useEffect(() => {
    if (teacher && !submitAsStudent) return;
    const ready = multiple ? sel.every((x) => x.length > 0) : sel.some((x, i) => x.length > 0 && !sent.has(i));
    if (!ready) return;
    const payload = sel.map((x) => x);
    if (multiple) send(payload);
    else {
      const filled = sel.map((x, i) => (x.length > 0 ? i : -1)).filter((i) => i >= 0);
      setSent((prev) => new Set([...prev, ...filled]));
      send(payload);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, multiple]);

  // Восстановить выбранное: последний ответ ученика/учителя, а после сброса — чисто.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const a = (last as { answer?: unknown } | undefined)?.answer;
    if (Array.isArray(a)) {
      const parsed = (a as unknown[]).map((x) => (Array.isArray(x) ? x.map(Number) : []));
      setSel((prev) => (JSON.stringify(prev) === JSON.stringify(parsed) ? prev : parsed));
      return;
    }
    if (fieldSubs.length === 0) {
      setSel((prev) => (prev.some((x) => x.length) ? p.questions.map(() => []) : prev));
      setSent((prev) => (prev.size ? new Set<number>() : prev));
    }
  }, [fieldSubs]);

  // верные варианты: учителю — из блока, ученику в классе — из ответа сервера
  const correctFromResult = (qi: number): number[] => {
    // сервер отдаёт правильный ответ в том же виде, что и в блоке: { correct: [[oi], ...] }
    const raw = (result as { correct?: unknown } | null)?.correct as
      | { correct?: number[][] }
      | number[][]
      | undefined;
    const rows = Array.isArray(raw) ? raw : raw?.correct;
    if (!Array.isArray(rows)) return [];
    const row = rows[qi];
    return Array.isArray(row) ? row.map(Number) : [];
  };
  const correctFor = (qi: number): number[] => {
    if (teacher || showHint) return correct[qi] ?? [];
    if (revealCorrect && answered(qi) && !fieldOK(qi)) return correctFromResult(qi);
    return [];
  };

  return (
    <div>
      <Heading text={p.heading} />
      {p.questions.map((q, qi) => (
        <div key={qi} className="w-full">
        <AnswerHint
          className="block w-full"
          text={showHint ? (correct[qi] ?? []).map((oi) => q.options[oi]).join(", ") : undefined}
        >
          <div className="mb-4">
            <div className="mb-2 flex items-center gap-2">
              <div className="whitespace-pre-wrap font-medium"><Html html={q.prompt} className="[&_p]:my-0" /></div>
            </div>
            <div className="space-y-1">
              {q.options.map((option, oi) => {
                const picked = (sel[qi] ?? []).includes(oi);
                const closed = answered(qi);
                const ok = fieldOK(qi);
                const showAsCorrect = correctFor(qi).includes(oi);
                const teacherShow = showHint && showAnswers;
                const cls = teacherShow
                  ? showAsCorrect
                    ? "border-emerald-400 bg-emerald-50"
                    : picked
                      ? "border-brand bg-brand-soft/40"
                      : "border-hairline hover:border-brand"
                  : !closed
                  ? picked
                    ? "border-brand bg-brand-soft/40"
                    : "border-hairline hover:border-brand"
                  : picked && ok
                    ? "border-emerald-400 bg-emerald-50"
                    : picked && !ok
                      ? "border-rose-400 bg-rose-50"
                      : showAsCorrect
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-hairline";
                return (
                  <label
                    key={oi}
                    data-target-id={tid("q", qi) + `-item-${oi}`}
                    className={`group/opt flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm transition ${cls}`}
                  >
                    <input
                      type={multiple ? "checkbox" : "radio"}
                      name={multiple ? undefined : `test-${qi}`}
                      checked={picked}
                      disabled={closed}
                      onChange={() =>
                        multiple ? toggle(qi, oi) : setSel((prev) => prev.map((x, i) => (i === qi ? [oi] : x)))
                      }
                      className={`mt-0.5 h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-full border-2 transition disabled:cursor-default ${
                        teacherShow && showAsCorrect
                          ? "border-emerald-300 bg-emerald-100"
                          : picked && closed && ok
                          ? "border-emerald-300 bg-emerald-100"
                          : picked && closed && !ok
                            ? "border-rose-300 bg-rose-100"
                            : showAsCorrect
                              ? "border-emerald-300 bg-emerald-100"
                              : picked
                                ? "border-brand bg-brand-soft"
                                : "border-[#c9cddb] bg-white"
                      }`}
                    />
                    <span className="min-w-0 flex-1"><Html html={option} className="[&_p]:my-0" /></span>

                  </label>
                );
              })}
            </div>
          </div>
        </AnswerHint>
        </div>
      ))}
    </div>
  );
}

function TrueFalse({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  revealCorrect,
  studentAnswer,
  teacherSubmissions,
}: {
  p: TrueFalsePayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  revealCorrect: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const [ans, setAns] = useState<string[]>(() => {
    const raw = studentAnswer as unknown;
    const saved = Array.isArray(raw) ? (raw as string[]) : (raw as TrueFalseAnswer | undefined)?.answers;
    return Array.isArray(saved) ? p.statements.map((_, i) => String(saved[i] ?? "")) : p.statements.map(() => "");
  });
  const { result, busy, send } = useSender(submit);
  const correct = ((answer as TrueFalseAnswer | undefined)?.answers ?? []) as string[];
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = teacher ? (teacherSubmissions ?? []) : useContext(FieldResultsContext);
  const fieldState = (i: number) => (lastFieldAnswered(fieldSubs, i) ? fieldSubs[fieldSubs.length - 1]?.fieldResults?.[i] : undefined);
  const locked = (i: number) =>
    fieldState(i) === true ||
    (attemptMax > 0 && fieldAttemptCount(fieldSubs, i) >= attemptMax && fieldState(i) === false);
  const opts = p.notStated ? [["true", "верно"], ["false", "неверно"], ["ns", "не сказано"]] : [["true", "верно"], ["false", "неверно"]];
  // Последний ответ ученика/учителя — сразу в выбранных вариантах; сброс чистит.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const raw = last?.answer as unknown;
    const a = Array.isArray(raw) ? (raw as string[]) : (raw as TrueFalseAnswer | undefined)?.answers;
    if (Array.isArray(a)) setAns(p.statements.map((_, i) => String(a[i] ?? "")));
    else if (fieldSubs.length === 0) setAns(p.statements.map(() => ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);
  const showCorrectFor = (i: number) =>
    showAnswers ||
    teacher ||
    (revealCorrect && attemptMax > 0 && fieldAttemptCount(fieldSubs, i) >= attemptMax && fieldState(i) === false);
  return (
    <div>
      <Heading text={p.heading} />
      {p.statements.map((s, i) => (
        <AnswerHint
          key={i}
          className="block"
          text={showHint ? (opts.find(([v]) => v === correct[i])?.[1] ?? correct[i]) : undefined}
        >
        <div className="mb-3">
          <div className="mb-1 flex items-center gap-2">
            <p className="whitespace-pre-wrap text-sm">{s.text}</p>
            <AttemptDots max={attemptMax} used={fieldAttemptCount(fieldSubs, i)} states={fieldAttemptStates(fieldSubs, i)} total={opts.length} correct={showHint ? (opts.find(([v]) => v === correct[i])?.[1] ?? correct[i]) : undefined} history={fieldHistory(fieldSubs, i)} commentKey={tid("q", i)} vertical />
          </div>
          <div className={`flex gap-1.5 ${locked(i) ? "opacity-60" : ""}`}>
            {opts.map(([v, label]) => {
              const isCorrect = showCorrectFor(i) && correct[i] === v;
              return (
                <button
                  key={v}
                  data-target-id={tid("q", i) + `-item-${v}`}
                  disabled={locked(i)}
                  onClick={() => {
                    const next = ans.map((x, j) => (j === i ? v : x));
                    setAns(next);
                    void send(next, i).catch(() => {});
                  }}
                  title={isCorrect ? "Верный ответ" : undefined}
                  className={`rounded-lg border px-2.5 py-1 text-xs ${
                    ans[i] === v
                      ? "border-brand bg-brand-soft"
                      : isCorrect && showAnswers
                        ? "border-emerald-400 bg-emerald-50 text-emerald-800"
                        : isCorrect
                          ? "border-emerald-200 bg-white"
                          : "border-hairline bg-white"
                  }`}
                >
                  {label}
                  {isCorrect && <span className="ml-1 font-bold text-emerald-700">✓</span>}
                </button>
              );
            })}
          </div>
        </div>
        </AnswerHint>
      ))}
      {!teacher && <Result r={result} />}
    </div>
  );
}

function fieldAttemptCount(subs: Submission[], index: number): number {
  // Попытка по пропуску — это отправка, в которой значение ЭТОГО пропуска
  // изменилось. Блок отправляется целиком (щелчок по любому пропуску шлёт весь
  // массив), поэтому «ответил на другой пропуск» не должен тратить попытку
  // этого — иначе счётчики накручиваются на все уже заполненные поля.
  let n = 0;
  let prev = "";
  for (const s of subs) {
    const arr = Array.isArray(s.answer) ? s.answer : [];
    const v = String(arr[index] ?? "").trim();
    // повторный выбор того же варианта тоже попытка: сервер помечает поле фокусом
    const focused = s.focusField === index;
    if (v && (v !== prev || focused)) n++;
    if (v) prev = v;
  }
  return n;
}

// Результат каждой попытки по пропуску (старые → новые) — для цвета точек.
// Заполнен ли индекс в ответе-массиве (для fieldState: пустые пропуски не краснеют).
function fieldAnswered(arr: unknown[], index: number): boolean {
  const v = arr[index];
  if (v === undefined || v === null) return false;
  if (typeof v === "number") return v >= 0;
  if (Array.isArray(v)) return v.length > 0;
  const s = String(v).trim();
  return s !== "" && s !== "-1";
}
function lastFieldAnswered(subs: Submission[], index: number): boolean {
  const last = subs[subs.length - 1];
  return fieldAnswered(Array.isArray(last?.answer) ? (last.answer as unknown[]) : [], index);
}
function fieldAttemptStates(subs: Submission[], index: number): (boolean | undefined)[] {
  const out: (boolean | undefined)[] = [];
  let prev = "";
  for (const s of subs) {
    const arr = Array.isArray(s.answer) ? s.answer : [];
    const v = String(arr[index] ?? "").trim();
    const focused = s.focusField === index;
    if (v && (v !== prev || focused)) out.push(s.fieldResults?.[index]);
    if (v) prev = v;
  }
  return out;
}

// Выпадашка пропуска: в отличие от нативного select, повторный выбор того же
// варианта тоже отправляет ответ и тратит попытку.
function GapPicker({ value, options, disabled, className, title, correct, showCorrect, onPick }: {
  value: string;
  options: string[];
  disabled?: boolean;
  className?: string;
  title?: string;
  correct?: string[];
  showCorrect?: boolean;
  onPick: (val: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLSpanElement>(null);

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - 190)),
      top: Math.min(r.bottom + 4, window.innerHeight - 220),
    });
  };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      if (btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const update = () => place();
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  return (
    <span className="relative inline-block align-middle" title={title}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          place();
          setOpen((v) => !v);
        }}
        className={`inline-flex min-w-[5.5rem] items-center justify-between gap-1 text-left ${className ?? ""} ${disabled ? "opacity-70" : "hover:border-brand"}`}
      >
        <span className="truncate">{value || "\u00a0"}</span>
        <span className="text-[10px] text-ink-soft">▼</span>
      </button>
      {open && createPortal(
        <span
          ref={menuRef}
          style={{ position: "fixed", left: pos.left, top: pos.top }}
          className="z-[6000] block min-w-[10rem] overflow-y-auto rounded-lg border border-hairline bg-white py-1 shadow-2xl"
        >
          {options.map((o) => {
            const ok = !!showCorrect && (correct ?? []).some((v) => v.toLowerCase() === o.toLowerCase());
            return (
              <button
                key={o}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPick(o);
                }}
                className={`block w-full whitespace-nowrap px-3 py-1 text-left text-sm hover:bg-page ${o === value ? "font-semibold text-brand-strong" : ""}`}
              >
                {o}{ok ? " ✓" : ""}
              </button>
            );
          })}
        </span>,
        document.body,
      )}
    </span>
  );
}

function Cloze({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
  teacherSubmissions,
}: {
  p: ClozePayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const [ans, setAns] = useState<string[]>(() =>
    showHint && showAnswers
      ? ((answer as ClozeAnswer | undefined)?.answers ?? []).map((row) => String((row ?? [])[0] ?? ""))
      : p.gaps.map(() => ""),
  );
  // какие поля пользователь правит прямо сейчас: их не перетираем ответом из сохранения
  const [dirty, setDirty] = useState<Set<number>>(new Set());
  // пропуски, по которым только что был неверный ответ — коротко мигаем рамкой
  const [flashing, setFlashing] = useState<number[]>([]);
  const { result, busy, send } = useSender(submit);
  const parts = p.text.split(GAP);
  const correct = ((answer as ClozeAnswer | undefined)?.answers ?? []) as string[][];
  // когда попытки закончились, сервер присылает верные значения — показываем их в поле
  const solutionRows = ((result as { solution?: ClozeAnswer } | null)?.solution?.answers ?? []) as string[][];
  const solutionFor = (i: number): string => {
    const row = solutionRows[i];
    if (Array.isArray(row) && row.length) return String(row[0]);
    const own = correct[i];
    return Array.isArray(own) && own.length ? String(own[0]) : "";
  };
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = teacher ? (teacherSubmissions ?? []) : useContext(FieldResultsContext);
  useEffect(() => {
    // Ответ всегда берём из последней отправки: так видят и ученик, и учитель
    // (в т.ч. ответ учителя за ученика), и после перезагрузки поле не пустеет
    // на первой попытке. Пустой список — сброс ответов: чистим поля сразу,
    // без перезагрузки страницы.
    const last = fieldSubs[fieldSubs.length - 1];
    if (Array.isArray(last?.answer)) {
      setAns((prev) =>
        prev.map((cur, i) => (dirty.has(i) ? cur : String((last.answer as string[])[i] ?? ""))),
      );
    } else if (fieldSubs.length === 0) {
      setAns(p.gaps.map(() => ""));
      setDirty(new Set());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);
  // Для учителя берём ответ из ТОГО ЖЕ списка, из которого считаются точки:
  // отдельный проп studentAnswer мог отставать от WS-слияния, и тогда точки
  // обновлялись, а текст ответа оставался от предыдущей попытки.
  const lastForAnswer = fieldSubs[fieldSubs.length - 1];

  const attemptsFor = (i: number) => fieldAttemptCount(fieldSubs, i);

  // мигание — только на новую неверную попытку (по фокусу отправки)
  const lastSubID = fieldSubs[fieldSubs.length - 1]?.id;
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    if (!last || !Array.isArray(last.fieldResults)) {
      setFlashing([]);
      return;
    }
    const prev = fieldSubs[fieldSubs.length - 2];
    const prevAnswer = Array.isArray(prev?.answer) ? (prev.answer as string[]) : [];
    const curAnswer = Array.isArray(last.answer) ? (last.answer as string[]) : [];
    const focus = typeof last.focusField === "number" ? last.focusField : -1;
    const bad = last.fieldResults
      .map((ok, i) => {
        if (ok !== false) return -1;
        const changed = String(curAnswer[i] ?? "") !== String(prevAnswer[i] ?? "");
        return i === focus || changed ? i : -1;
      })
      .filter((i) => i >= 0);
    if (!bad.length) {
      setFlashing([]);
      return;
    }
    setFlashing(bad);
    const timer = window.setTimeout(() => setFlashing([]), 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSubID]);
  const fieldState = (i: number) => (lastFieldAnswered(fieldSubs, i) ? fieldSubs[fieldSubs.length - 1]?.fieldResults?.[i] : undefined);
  const exhausted = (i: number) => attemptMax > 0 && attemptsFor(i) >= attemptMax && fieldState(i) === false;
  const locked = (i: number) => fieldState(i) === true || exhausted(i);
  const shownAnswer = (i: number) => {
    // Если поле правится — показываем ровно то, что в нём есть (можно стереть всё).
    if (dirty.has(i)) return ans[i];
    if (Array.isArray(lastForAnswer?.answer)) {
      const fromSub = String((lastForAnswer.answer as string[])[i] ?? "");
      if (!ans[i] && fromSub) return fromSub;
    }
    return ans[i];
  };
  const fieldClass = (i: number) => {
    if (locked(i)) return "border-emerald-400";
    if (flashing.includes(i)) return "border-hairline field-flash-wrong";
    return "border-hairline";
  };
  return (
    <div>
      <Heading text={p.heading} />
      <p className="min-w-0 break-words leading-8">
        {parts.map((seg, i) => {
          const gapAnswer = correct[i]?.join(" / ") ?? "";
          const hint = p.gaps[i]?.hint ?? "";
          return (
            <span key={i}>
              <Html html={seg} />
              {i < parts.length - 1 &&
                (p.mode === "select" ? (
                  <AnswerHint text={showHint ? gapAnswer || hint : undefined}>
                    <span className="mx-1 inline-flex items-center gap-1 align-middle" data-gap-index={i + 1} data-target-id={tid("gap", i + 1)}>
                      <GapPicker
                        key={`g${i}-${attemptsFor(i)}`}
                        value={shownAnswer(i)}
                        options={p.gaps[i]?.options ?? []}
                        showCorrect={showHint && showAnswers}
                        correct={correct[i] ?? []}
                        title={teacher && gapAnswer ? `Верный ответ: ${gapAnswer}` : undefined}
                        disabled={locked(i)}
                        className={`rounded-lg border px-1 py-0.5 text-sm ${fieldClass(i)}`}
                        onPick={(val) => {
             // выбор того же варианта — тоже попытка
                          const next = ans.map((x, j) => (j === i ? val : x));
                          setAns(next);
                          if (val) send(next, i);
                        }}
                      />
                      <AttemptDots max={attemptMax} used={attemptsFor(i)} states={fieldAttemptStates(fieldSubs, i)} total={(p.gaps[i]?.options ?? []).length} correct={showHint ? gapAnswer || hint : undefined} history={fieldHistory(fieldSubs, i)} commentKey={tid("gap", i + 1)} vertical />
                    </span>
                  </AnswerHint>
                ) : (
                  <AnswerHint text={showHint ? gapAnswer || hint : undefined}>
                    <span className="mx-1 inline-flex items-center gap-1 align-middle" data-gap-index={i + 1} data-target-id={tid("gap", i + 1)}>
                      <input
                        value={exhausted(i) ? solutionFor(i) || shownAnswer(i) : shownAnswer(i)}
                        onChange={(e) => {
                          const v = e.target.value;
                          setAns((prev) => prev.map((x, j) => (j === i ? v : x)));
                          setDirty((prev) => new Set(prev).add(i));
                        }}
                        onBlur={() => {
                          if (ans[i].trim()) send(ans);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && ans[i].trim()) send(ans);
                        }}
                        placeholder={hint}
                        disabled={!teacher && locked(i)}
                        title={teacher && gapAnswer ? `Верный ответ: ${gapAnswer}` : undefined}
                        className={`w-28 rounded-lg border px-1.5 py-0.5 text-sm ${fieldClass(i)}`}
                      />
                      <AttemptDots max={attemptMax} used={attemptsFor(i)} states={fieldAttemptStates(fieldSubs, i)} correct={showHint ? gapAnswer || hint : undefined} history={fieldHistory(fieldSubs, i)} commentKey={tid("gap", i + 1)} vertical />
                    </span>
                  </AnswerHint>
                ))}
            </span>
          );
        })}
      </p>
    </div>
  );
}

function WordBank({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
  teacherSubmissions,
}: {
  p: WordBankPayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const parts = p.text.split(GAP);
  const gapCount = parts.length - 1;
  const extraSlots = Math.max(0, Number(p.extraSlots || 0));
  const [ans, setAns] = useState<number[]>(() => {
    const base = Array.from({ length: gapCount + extraSlots }, () => -1);
    if (!teacher || !Array.isArray(studentAnswer)) return base;
    return base.map((_, i) => {
      const word = String((studentAnswer as string[])[i] ?? "").toLowerCase();
      return (p.words ?? []).findIndex((w) => w.toLowerCase() === word);
    });
  });
  const [picked, setPicked] = useState<number | null>(null);
  const [checkFields, setCheckFields] = useState<boolean[] | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [flashing, setFlashing] = useState<number[]>([]);
  const { send } = useSender(submit);
  const correct = ((answer as WordBankAnswer | undefined)?.answers ?? []) as string[][];
  const correctExtras = ((answer as WordBankAnswer | undefined)?.extras ?? []) as string[];
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = teacher ? (teacherSubmissions ?? []) : useContext(FieldResultsContext);
  const fieldState = (i: number) => (lastFieldAnswered(fieldSubs, i) ? fieldSubs[fieldSubs.length - 1]?.fieldResults?.[i] : undefined);
  const attempts = (i: number) => fieldAttemptCount(fieldSubs, i);
  const solved = (i: number) => fieldState(i) === true;
 // Попытки исчерпаны: верное слово ставится автоматически и поле закрывается.
  const exhausted = (i: number) => attemptMax > 0 && attempts(i) >= attemptMax && fieldState(i) === false && !solved(i);
  const locked = (i: number) => solved(i) || exhausted(i);
 // Неверный ответ в поле не остаётся: показываем только верное
  // слово, а после трёх ошибок — автоматически подставленное верное.
  const shownWord = (i: number) => {
    if (solved(i)) {
      const last = fieldSubs[fieldSubs.length - 1];
      const arr = Array.isArray(last?.answer) ? (last.answer as string[]) : [];
      if (String(arr[i] ?? "").trim()) return String(arr[i]);
    }
    if (exhausted(i)) {
      // верное слово подставляет сервер (ключ ученику не отдаётся) — берём из отправки
      const last = fieldSubs[fieldSubs.length - 1];
      const arr = Array.isArray(last?.answer) ? (last.answer as string[]) : [];
      return String(arr[i] ?? "");
    }
    // до первой отправки показываем локальный выбор, но только пока он не проверен
    const last = fieldSubs[fieldSubs.length - 1];
    if (!last || !Array.isArray(last.fieldResults)) {
      const local = ans[i];
      return local >= 0 ? p.words[local] ?? "" : "";
    }
    const lastAnswer = Array.isArray(last.answer) ? (last.answer as string[]) : [];
    return String(lastAnswer[i] ?? "");
  };
  const wordAt = (i: number) => (ans[i] >= 0 ? p.words[ans[i]] ?? "" : "");
  // Занятые слова: те, что сейчас стоят в полях (включая автоподстановку).
  const usedByValue = new Map<string, number>();
  for (let i = 0; i < gapCount + extraSlots; i++) {
    const w = shownWord(i).trim().toLowerCase();
    if (!w) continue;
    usedByValue.set(w, (usedByValue.get(w) ?? 0) + 1);
  }
 // слова из банка можно использовать в нескольких пропусках
  const disabledTiles = new Set<number>();
 // Пока слово «в руке», поля, куда оно подходит, подсвечиваются зелёным.
  const matches = (i: number) => {
    if (!showHint) return false;
    if (picked === null) return false;
    const w = (p.words[picked] ?? "").trim().toLowerCase();
    if (!w) return false;
    const list = i < gapCount ? correct[i] ?? [] : [correctExtras[i - gapCount] ?? ""];
    return list.some((c) => c.trim().toLowerCase() === w);
  };
  // Подмигивание неверного ответа — по факту новой отправки с ошибкой.
  const lastSubId = fieldSubs[fieldSubs.length - 1]?.id;
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    if (!last || !Array.isArray(last.fieldResults)) return;
    const arr = Array.isArray(last.answer) ? (last.answer as string[]) : [];
    const prev = fieldSubs.length > 1 ? fieldSubs[fieldSubs.length - 2] : undefined;
    const prevArr = Array.isArray(prev?.answer) ? (prev.answer as string[]) : [];
    const focus = typeof last.focusField === "number" ? last.focusField : -1;
    // мигает только то поле, куда реально поставили слово в ЭТОЙ отправке:
    // иначе повторная отправка блока подсвечивала уже отвеченные-неверные пропуски
    const bad = last.fieldResults
      .map((ok, i) => {
        if (ok !== false) return -1;
        const v = String(arr[i] ?? "").trim();
        if (!v) return -1;
        const changed = String(prevArr[i] ?? "").trim() !== v;
        return i === focus || changed ? i : -1;
      })
      .filter((i) => i >= 0);
    if (!bad.length) return;
    setFlashing(bad);
    const t = setTimeout(() => setFlashing([]), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSubId]);
  // Последний ответ и сброс — сразу в полях банка.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const arr = Array.isArray(last?.answer) ? (last.answer as string[]) : null;
    if (arr) {
      setAns((prev) =>
        prev.map((_, i) => (p.words ?? []).findIndex((w) => w.toLowerCase() === String(arr[i] ?? "").toLowerCase())),
      );
    } else if (fieldSubs.length === 0) {
      setAns((prev) => (prev.some((x) => x >= 0) ? prev.map(() => -1) : prev));
      setPicked(null);
      setCheckFields(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);
  const fieldClass = (i: number) => {
    if (flashing.includes(i)) return "border-hairline field-flash-wrong";
    if (locked(i)) return "border-emerald-400 bg-white";
    if (matches(i)) return "border-emerald-200 bg-emerald-50";
  // Пустой пропуск — нейтральная рамка, а не акцентная
    return "border-hairline bg-white";
  };
  const assign = (slot: number, wordIndex: number) => {
    if (locked(slot)) return;
    if (wordIndex < 0 || wordIndex >= (p.words ?? []).length) return;
    if (disabledTiles.has(wordIndex)) return;
    // Полный массив собираем из того, что реально стоит в полях: иначе отправка
    // содержала только новый пропуск и затирала ранее данные ответы (важно для
    // ответа учителя за ученика и после перезагрузки).
    const next = Array.from({ length: gapCount + extraSlots }, (_, i) => {
      if (i === slot) return wordIndex;
      const w = shownWord(i).trim().toLowerCase();
      if (!w) return -1;
      return (p.words ?? []).findIndex((x) => x.toLowerCase() === w);
    });
    setAns(next);
    setPicked(null);
    send(next.map((i) => (i >= 0 ? p.words[i] ?? "" : "")), slot);
  };
  const renderSlot = (i: number, key: string) => (
    <AnswerHint key={key} text={showHint ? ((i < gapCount ? (correct[i] ?? []).join(" / ") : correctExtras[i - gapCount]) || undefined) : undefined}>
    <span className="mx-1 inline-flex items-center gap-1 align-middle" data-target-id={tid("slot", i)}>
      <button
        onDragOver={(e) => { if (!locked(i)) e.preventDefault(); }}
        onDrop={(e) => {
          e.preventDefault();
          const raw = e.dataTransfer.getData("text/plain");
          const wi = raw !== "" ? Number(raw) : picked;
          if (wi === null || Number.isNaN(wi)) return;
          assign(i, wi);
        }}
        onClick={() => {
          if (picked === null || locked(i)) return;
          assign(i, picked);
        }}
        disabled={locked(i)}
        title={showAnswers ? (i < gapCount ? (correct[i] ?? []).join(" / ") : correctExtras[i - gapCount]) : undefined}
        className={`inline-flex min-h-8 min-w-24 items-center rounded-lg border px-2 py-1 text-sm ${fieldClass(i)}`}
      >
        <span>{shownWord(i)}</span>
      </button>
      {showHint && showAnswers && (i < gapCount ? (correct[i] ?? []) : [correctExtras[i - gapCount] ?? ""]).filter(Boolean).length > 0 && (
        <span className="text-xs font-semibold text-emerald-600">
          {(i < gapCount ? correct[i] ?? [] : [correctExtras[i - gapCount] ?? ""]).filter(Boolean).join(" / ")}
        </span>
      )}
      <AttemptDots max={attemptMax} used={attempts(i)} states={fieldAttemptStates(fieldSubs, i)} history={fieldHistory(fieldSubs, i)} commentKey={tid("gap", i)} vertical />
    </span>
    </AnswerHint>
  );
  return (
    <div>
      <Heading text={p.heading} />
      <div className="sticky top-[var(--bank-top,64px)] z-20 -mx-1 mb-3 rounded-xl bg-page/80 px-3 py-2.5 backdrop-blur">
        <div className="flex flex-wrap gap-2" data-target-id={tid("bank")}>
          {(p.words ?? []).map((w, wi) => {
            const off = disabledTiles.has(wi);
            return (
              <button
                key={wi}
                data-target-id={tid("word", wi)}
                draggable={!off}
                onDragStart={(e) => {
                  setPicked(wi);
                  setDragging(wi);
                  e.dataTransfer.setData("text/plain", String(wi));
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setDragImage(e.currentTarget, 20, 20);
                }}
                onDragEnd={() => setDragging(null)}
                onClick={() => { if (!off) setPicked(picked === wi ? null : wi); }}
                disabled={off}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${
                  off
                    ? "border-dashed border-hairline bg-page text-ink-soft/70"
                    : dragging === wi
                      ? "border-dashed border-brand/50 bg-brand-soft/40 opacity-70"
                      : picked === wi
                        ? "border-brand bg-brand-soft"
                        : "cursor-grab border-hairline bg-white active:cursor-grabbing"
                }`}
              >
                <Dots />
                <span><Html html={w} /></span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="leading-8">
        {parts.map((seg, i) => (
          <span key={i}>
            <Html html={seg} />
            {i < parts.length - 1 && renderSlot(i, "g" + i)}
          </span>
        ))}
      </p>
      {extraSlots > 0 && (
        <div className="mt-4 rounded-xl border border-dashed border-ink-soft/35 bg-page/60 p-3">
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wide text-ink-soft">Лишние слова</p>
          <div className="flex flex-wrap gap-2" data-target-id={tid("bank")}>
            {Array.from({ length: extraSlots }).map((_, k) => renderSlot(gapCount + k, "x" + k))}
          </div>
        </div>
      )}
    </div>
  );
}


function Order({
  p,
  answer,
  submit,
  checkAnswer,
  seed,
  teacher,
  preview,
  showAnswers,
  studentAnswer,
}: {
  p: OrderPayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  checkAnswer?: (a: unknown, opts?: { index?: number }) => Promise<{ ok?: boolean; fields?: boolean[]; correctColumn?: number }>;
  seed: number;
  teacher: boolean;
  preview?: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
}) {
  const items = p.items ?? [];
  const total = items.length;
  // «(1 extra word)»: последние N слов — лишние, их не ставим в предложение,
  // но в ответе они должны присутствовать (формат проверки канонический).
  const extraMatch = /\((\d+)\s*extra words?\)/i.exec(p.heading || "");
  const extraCount = Math.min(Number(extraMatch?.[1] ?? 0) || 0, Math.max(0, total - 1));
  const sentenceCount = total - extraCount;
  const extraIndices = useMemo(() => Array.from({ length: extraCount }, (_, i) => sentenceCount + i), [extraCount, sentenceCount]);
  const shuffled = useMemo(() => shuffle(items.map((t, i) => ({ t, i })), seed), [items, seed]);
  const fieldSubs = useContext(FieldResultsContext);
  const maxAttempts = useContext(FieldAttemptsContext);
  const [slots, setSlots] = useState<(number | null)[]>(() => {
    if (studentAnswer !== undefined && Array.isArray(studentAnswer) && (studentAnswer as number[]).length === total) {
      return (studentAnswer as number[]).map((x) => (x >= 0 ? x : null));
    }
    return Array.from({ length: total }, () => null);
  });
  const [picked, setPicked] = useState<number | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const { result, busy, send } = useSender(submit);
  const correct = (answer as OrderAnswer | undefined)?.order ?? items.map((_, i) => i);
  const bank = shuffled.filter(({ i }) => !slots.includes(i));
  const filled = slots.slice(0, sentenceCount).every((x) => x !== null);
  const answerValue = [...slots.slice(0, sentenceCount), ...extraIndices];
  // собрал все слова предложения — сразу сохраняем, без отдельного нажатия «Завершено»
  useAutoSubmit(filled, filled ? answerValue : null, send);
  const fields = result?.fields;
  const last = fieldSubs[fieldSubs.length - 1];
  const lastOk = last?.fieldResults ? (last.fieldResults as boolean[]).every(Boolean) : undefined;
  const orderHistory = fieldSubs.map((s) => {
    const arr = Array.isArray(s.answer) ? (s.answer as number[]) : [];
    return { value: arr.map((i) => (i >= 0 && i < items.length ? items[i] : "—")).join("  "), ok: s.status === "auto_ok" };
  });
  // для text_order fieldResults может отсутствовать, поэтому точки и попап
  // считаем по статусу проверки, иначе они противоречат друг другу
  const orderStates = fieldSubs.map((s) => s.status === "auto_ok");
  const orderLastOk = last?.status === "auto_ok";
  const canHint = teacher || !!preview;

  // Последний ответ ученика/учителя и сброс — сразу в слотах.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const a = last?.answer;
    if (Array.isArray(a) && a.length === total) {
      const next = (a as number[]).map((x) => (typeof x === "number" && x >= 0 ? x : null));
      setSlots((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } else if (fieldSubs.length === 0) {
      setSlots((prev) => (prev.some((x) => x !== null) ? Array.from({ length: total }, () => null) : prev));
      setPicked(null);
      setHighlight(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length, total]);

  function place(slot: number, wi: number) {
    setSlots((prev) => {
      const next = [...prev];
      const old = next[slot];
      const from = next.indexOf(wi);
      if (from >= 0) next[from] = old;
      next[slot] = wi;
      return next;
    });
    setPicked(null);
  }

  function drop(e: React.DragEvent, slot: number) {
    e.preventDefault();
    const raw = e.dataTransfer.getData("text/plain");
    if (!raw) return;
    const [kind, idxRaw] = raw.split(":");
    const idx = Number(idxRaw);
    if (Number.isNaN(idx)) return;
    if (kind === "bank") place(slot, idx);
    else {
      setSlots((prev) => {
        const next = [...prev];
        [next[idx], next[slot]] = [next[slot], next[idx]];
        return next;
      });
    }
  }

  return (
    <div>
      <Heading text={p.heading} />
      {showAnswers && (
        <p className="mb-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <b>Верный порядок:</b> {correct.map((oi, k) => `${k + 1}) ${items[oi] ?? "—"}`).join("  ")}
        </p>
      )}
      <div className="mb-3 flex flex-wrap gap-2 rounded-xl bg-[#f1f3f8] p-3">
        {bank.map(({ t, i }) => (
          <button
            key={i}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData("text/plain", `bank:${i}`); setPicked(i); }}
            onDragEnd={() => setPicked(null)}
            onClick={() => {
              if (canHint) setHighlight(i);
              if (!teacher) setPicked(picked === i ? null : i);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1.5 text-sm ${picked === i ? "border-brand ring-1 ring-brand" : ""} ${highlight === i ? "border-sky-400 ring-2 ring-sky-300" : "border-hairline"}`}
          >
            <span className="text-[10px] leading-none text-ink-soft/50">⠿</span>
            {t}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-2 rounded-xl bg-[#f1f3f8] p-2">
        {slots.slice(0, sentenceCount).map((wi, si) => {
          const f = wi !== null && fields ? fields[si] : undefined;
          const cls = f === true ? "border-emerald-400 bg-emerald-50" : f === false ? "border-rose-400 bg-rose-50" : "border-ink-soft/25 bg-white";
          const isTarget = teacher && highlight !== null && wi === null && correct[si] === highlight;
          return (
            <div
              key={si}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => drop(e, si)}
              onClick={() => { if (!teacher && picked !== null) place(si, picked); }}
              className={`grid h-9 min-w-[58px] place-items-center rounded-md border px-2 ${cls} ${isTarget ? "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-300" : ""}`}
            >
              {wi === null ? null : (
                <button
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", `slot:${si}`); }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (canHint) setHighlight(wi);
                    if (!teacher) setSlots((prev) => prev.map((x, j) => (j === si ? null : x)));
                  }}
                  className="inline-flex cursor-grab items-center gap-1 text-sm"
                >
                  <span className="text-[10px] leading-none text-ink-soft/50">⠿</span>
                  <Html html={items[wi]} className="[&_p]:my-0" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {!teacher && (
        <div className="flex items-center gap-2">
          <button
            disabled={!filled || busy || result?.status === "auto_ok"}
            onClick={() => void send(answerValue)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold ${filled && result?.status !== "auto_ok" ? "bg-brand text-white" : "bg-page text-ink-soft/50"}`}
          >
            Завершено
          </button>
          <AttemptDots max={3} used={fieldSubs.length} state={orderLastOk} states={orderStates} total={3} vertical history={orderHistory} />
        </div>
      )}
    </div>
  );
}

function Match({
  p,
  answer,
  submit,
  checkAnswer,
  seed,
  teacher,
  preview,
  showAnswers,
  studentAnswer,
}: {
  p: MatchPayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  checkAnswer?: (a: unknown, opts?: { index?: number }) => Promise<{ ok?: boolean; fields?: boolean[]; correctColumn?: number }>;
  seed: number;
  teacher: boolean;
  preview?: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
}) {
  const right = useMemo(() => shuffle(p.right.map((t, i) => ({ t, i })), seed), [p.right, seed]);
  const fieldSubs = useContext(FieldResultsContext);
  const maxAttempts = useContext(FieldAttemptsContext);
  const [pairs, setPairs] = useState<[number, number][]>(() =>
    studentAnswer !== undefined && Array.isArray((studentAnswer as MatchAnswer | undefined)?.pairs)
      ? ((studentAnswer as MatchAnswer).pairs)
      : [],
  );
  const [pickedLeft, setPickedLeft] = useState<number | null>(null);
  const [checkFields, setCheckFields] = useState<boolean[] | null>(null);
  const [highlightRight, setHighlightRight] = useState<number | null>(null);
  const { result, busy, send } = useSender(submit);
  useAutoSubmit(pairs.length === p.left.length, pairs, send);
  const showHint = useContext(TeacherHintContext);
  const correct = (answer as MatchAnswer | undefined)?.pairs ?? [];
  const fields = checkFields ?? result?.fields;
  const pairedRight = new Map(pairs.map((x) => [x[1], x[0]]));
  const canHint = teacher || !!preview;

  // Ответ и сброс — сразу в парах.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const a = (last?.answer as MatchAnswer | undefined)?.pairs;
    if (Array.isArray(a)) {
      setPairs((prev) => (JSON.stringify(prev) === JSON.stringify(a) ? prev : (a as [number, number][])));
    } else if (fieldSubs.length === 0) {
      setPairs((prev) => (prev.length ? [] : prev));
      setPickedLeft(null);
      setCheckFields(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);

  function pair(l: number, r: number) {
    const next: [number, number][] = [...pairs.filter((x) => x[0] !== l && x[1] !== r), [l, r]];
    setPairs(next);
    setPickedLeft(null);
    if (checkAnswer) checkAnswer(next).then((res) => setCheckFields(res.fields ?? null)).catch(() => {});
  }

  return (
    <div>
      <Heading text={p.heading} />
      {showAnswers && (
        <p className="mb-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <b>Верные пары:</b> {correct.map(([l, r]) => `${p.left[l] ?? "—"} → ${p.right[r] ?? "—"}`).join("; ")}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          {p.left.map((label, i) => {
            const pairNow = pairs.find((x) => x[0] === i);
            const f = pairNow && fields ? fields[i] : undefined;
            const cp = correct.find(([l]) => l === i);
            return (
              <AnswerHint key={i} className="block w-full" text={showHint ? (cp ? (p.right[cp[1]] ?? "") : "") : undefined}>
                <span className="mb-1.5 flex items-center gap-1">
                  <button
                    onClick={() => {
                      if (canHint) setHighlightRight(cp ? cp[1] : null);
                      if (!teacher) setPickedLeft(pickedLeft === i ? null : i);
                    }}
                    className={`flex-1 rounded-lg border px-2 py-1.5 text-left text-sm ${
                      f === true
                        ? "border-emerald-400 bg-emerald-50"
                        : f === false
                          ? "border-rose-400 bg-rose-50"
                          : pickedLeft === i ? "border-brand bg-brand-soft" : pairNow ? "border-brand/40 bg-page" : "border-hairline bg-white"
                    }`}
                  >
                    <span className="mr-1 text-[10px] text-ink-soft/50">⠿</span>
                    <Html html={label} className="[&_p]:my-0" />{pairNow && <span className="text-ink-soft"> → <Html html={p.right[pairNow[1]]} className="[&_p]:my-0" /></span>}
                  </button>
                  <AttemptDots max={maxAttempts} used={fieldAttemptCount(fieldSubs, i)} states={fieldAttemptStates(fieldSubs, i)} history={fieldHistory(fieldSubs, i)} total={p.left.length} vertical />
                </span>
              </AnswerHint>
            );
          })}
        </div>
        <div>
          {right.map(({ t: label, i }) => {
            const owner = pairedRight.get(i);
            const f = owner !== undefined && fields ? fields[owner] : undefined;
            const cls = f === true ? "border-emerald-400 bg-emerald-50" : f === false ? "border-rose-400 bg-rose-50" : owner !== undefined ? "border-brand/40 bg-page" : "border-hairline bg-white";
            return (
              <button
                key={i}
                onClick={() => {
                  if (canHint) setHighlightRight(i);
                  if (teacher || pickedLeft === null) return;
                  pair(pickedLeft, i);
                }}
                className={`mb-1.5 block w-full rounded-lg border px-2 py-1.5 text-left text-sm ${cls} ${canHint && highlightRight === i ? "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-300" : ""}`}
              >
                <span className="mr-1 text-[10px] text-ink-soft/50">⠿</span>
                <Html html={label} className="[&_p]:my-0" />
              </button>
            );
          })}
        </div>
      </div>
      <Verdict r={result} teacher={teacher} />
    </div>
  );
}

function Columns({
  p,
  answer,
  submit,
  checkAnswer,
  settings,
  seed,
  teacher,
  preview,
  showAnswers,
  studentAnswer,
}: {
  p: ColumnsPayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  checkAnswer?: (a: unknown, opts?: { index?: number }) => Promise<{ ok?: boolean; fields?: boolean[]; correctColumn?: number }>;
  settings?: { autoCheck?: "during" | "after"; timeLimitSec?: number };
  seed: number;
  teacher: boolean;
  preview?: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const words = useMemo(() => shuffle(p.words.map((t, i) => ({ t, i })), seed), [p.words, seed]);
  const [col, setCol] = useState<number[]>(() =>
    studentAnswer !== undefined && Array.isArray((studentAnswer as ColumnsAnswer | undefined)?.columns)
      ? (studentAnswer as ColumnsAnswer).columns
      : p.words.map(() => -1),
  );
  const [picked, setPicked] = useState<number | null>(null);
  const [checkFields, setCheckFields] = useState<boolean[] | null>(null);
  const [attempted, setAttempted] = useState<boolean[]>(() => p.words.map(() => false));
  const [wrong, setWrong] = useState<boolean[]>(() => p.words.map(() => false));
  const [highlightCol, setHighlightCol] = useState<number | null>(null);
  const [highlightWord, setHighlightWord] = useState<number | null>(null);
  const { result, send } = useSender(submit);
  useAutoSubmit(col.every((x) => x >= 0), col, send);
  const correct = (answer as ColumnsAnswer | undefined)?.columns ?? [];
  const canHint = teacher || !!preview;
  const afterMode = settings?.autoCheck === "after";
  useEffect(() => {
    if (!afterMode || !result?.fields) return;
    const f = result.fields;
    setCheckFields(f);
    setAttempted(f.map(() => true));
    setWrong(f.map((x) => !x));
  }, [afterMode, result]);

  // Ответ ученика/учителя и сброс — сразу в колонках.
  const fieldSubs = useContext(FieldResultsContext);
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const raw = last?.answer;
    const cols = Array.isArray(raw)
      ? (raw as number[])
      : Array.isArray((raw as ColumnsAnswer | undefined)?.columns)
        ? ((raw as ColumnsAnswer).columns as number[])
        : null;
    if (cols) {
      setCol((prev) => (JSON.stringify(prev) === JSON.stringify(cols) ? prev : cols));
    } else if (fieldSubs.length === 0) {
      setCol((prev) => (prev.some((x) => x >= 0) ? prev.map(() => -1) : prev));
      setAttempted(p.words.map(() => false));
      setWrong(p.words.map(() => false));
      setCheckFields(null);
      setPicked(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);

 // У колонок одна попытка на слово: неверное слово встаёт в правильную колонку, точка красная
  function place(i: number, ci: number) {
    if (attempted[i]) return;
    const next = col.map((x, j) => (j === i ? ci : x));
    setCol(next);
    setPicked(null);
    if (settings?.autoCheck === "after" || !checkAnswer) return;
    checkAnswer(next, { index: i }).then((r) => {
      const ok = r.fields?.[i] === true;
      setAttempted((prev) => prev.map((v, j) => (j === i ? true : v)));
      if (!ok) setWrong((prev) => prev.map((v, j) => (j === i ? true : v)));
      setCheckFields((prev) => {
        const f = prev ? [...prev] : (r.fields ?? []).slice();
        if (ok) f[i] = true;
        return f;
      });
      if (!ok && r.correctColumn !== undefined) {
        setCol((prev) => prev.map((x, j) => (j === i ? r.correctColumn! : x)));
        setCheckFields((prev) => {
          const f = prev ? [...prev] : (r.fields ?? []).slice();
          f[i] = true;
          return f;
        });
      }
    }).catch(() => {});
  }

  function dropOnColumn(e: React.DragEvent, ci: number) {
    e.preventDefault();
    const raw = e.dataTransfer.getData("text/plain");
    if (!raw) return;
    const idx = Number(raw.split(":")[1]);
    if (!Number.isNaN(idx)) place(idx, ci);
  }

  return (
    <div>
      <Heading text={p.heading} />
      {showAnswers && (
        <p className="mb-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <b>Верно:</b> {p.words.map((w, i) => `${w} → ${p.columns[correct[i]] ?? "—"}`).join("; ")}
        </p>
      )}
      <div className="sticky top-[var(--bank-top,64px)] z-20 -mx-1 mb-3 rounded-xl bg-page/80 px-3 py-2.5 backdrop-blur">
        <div className="flex flex-wrap gap-2">
        {words.map(({ t: label, i }) => {
          const placed = col[i] !== -1;
          return (
            <AnswerHint key={i} text={showHint ? (p.columns[correct[i]] ?? "") : undefined}>
              <button
                draggable={!placed && !attempted[i]}
                onDragStart={(e) => { e.dataTransfer.setData("text/plain", `word:${i}`); }}
                onClick={() => {
                  if (canHint) { setHighlightCol(correct[i] ?? null); setHighlightWord(i); }
                  if (!teacher && !placed && !attempted[i]) setPicked(picked === i ? null : i);
                }}
                disabled={placed}
                className={`rounded-lg border px-2.5 py-1 text-sm ${
                  placed
                    ? "border-hairline bg-white/40 text-ink-soft/30"
                    : picked === i ? "border-brand bg-brand-soft" : "border-hairline bg-white"
                } ${highlightWord === i && canHint ? "ring-2 ring-emerald-300" : ""}`}
              >
                <span className="mr-1 text-[10px] text-ink-soft/40">⠿</span>
                <Html html={label} className="[&_p]:my-0" />
              </button>
            </AnswerHint>
          );
        })}
        </div>
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${p.columns.length}, minmax(0, 1fr))` }}>
        {p.columns.map((c, ci) => (
          <div
            key={ci}
            role="button"
            tabIndex={0}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => dropOnColumn(e, ci)}
            onClick={() => { if (!teacher && picked !== null) place(picked, ci); }}
            className={`min-h-24 rounded-lg border border-dashed p-2 text-left ${highlightCol === ci && canHint ? "border-emerald-400 bg-emerald-50/40 ring-2 ring-emerald-300" : "border-ink-soft/30"}`}
          >
            <span className="mb-1 block text-xs font-semibold uppercase text-ink-soft"><Html html={c} /></span>
            <span className="flex flex-wrap items-center gap-1">
              {p.words.map((w, i) => {
                if (col[i] !== ci) return null;
                const done = attempted[i];
                const cls = done ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-300" : "bg-brand-soft";
                return (
                  <span key={i} className="inline-flex items-center gap-1">
                    <button
                      draggable={!done && !teacher}
                      onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/plain", `placed:${i}`); }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (canHint) { setHighlightCol(correct[i] ?? null); setHighlightWord(i); }
                        if (teacher || done) return;
                        const next = col.map((x, j) => (j === i ? -1 : x));
                        setCol(next);
                        if (checkAnswer) checkAnswer(next, { index: i }).then((r) => setCheckFields(r.fields ?? null)).catch(() => {});
                      }}
                      className={`rounded px-1.5 py-0.5 text-sm ${cls} ${done || teacher ? "" : "cursor-grab"}`}
                      title={done ? "Попытка использована" : teacher ? undefined : "Вернуть или перетащить в другую колонку"}
                    >
                      <Html html={w} className="[&_p]:my-0" />
                    </button>
                    {done && <AttemptDots max={1} used={1} state={!wrong[i]} total={1} vertical />}
                  </span>
                );
              })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Wordlist({ p }: { p: WordlistPayload }) {
  const [playing, setPlaying] = useState<number | null>(null);
  const lang = p.lang || "en";
  const speak = (i: number, word: string) => {
    const src = `/api/tts?word=${encodeURIComponent(word)}&lang=${encodeURIComponent(lang)}`;
    const audio = new window.Audio(src);
    setPlaying(i);
    audio.onended = () => setPlaying(null);
    audio.onerror = () => setPlaying(null);
    void audio.play().catch(() => setPlaying(null));
  };
  return (
    <div>
      <Heading text={p.heading} />
      <div className="space-y-1.5">
        {(p.words ?? []).map((w, i) => (
          <div key={i} className="flex items-start gap-2.5 border-b border-hairline/60 py-2 last:border-0">
            <button
              type="button"
              onClick={() => speak(i, w.word)}
              title="Озвучить"
              aria-label={`Озвучить ${w.word}`}
              className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border transition ${
                playing === i ? "border-brand bg-brand-soft text-brand-strong" : "border-hairline bg-white text-ink-soft hover:border-brand hover:text-brand-strong"
              }`}
            >
              <Volume2 size={15} />
            </button>
            <div className="min-w-0">
              <div className="font-semibold leading-5 text-ink"><Html html={w.word} /></div>
              {w.translation && <div className="mt-0.5 text-sm leading-5 text-ink-soft"><Html html={w.translation} /></div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Unscramble({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
}: {
  p: UnscramblePayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
}) {
  const items = p.items ?? [];
  const tid = useTargetId();
  const correct = (answer as UnscrambleAnswer | undefined)?.words ?? [];
  const target = (i: number) => (correct[i] || items[i]?.word || "").replace(/\s+/g, "");
  const [slots, setSlots] = useState<(string | null)[][]>(() =>
    items.map((it, i) => {
      const len = target(i).length;
      const saved = studentAnswer !== undefined && Array.isArray((studentAnswer as UnscrambleAnswer | undefined)?.words)
        ? String((studentAnswer as UnscrambleAnswer).words[i] ?? "")
        : "";
      return Array.from({ length: len }, (_, k) => (saved[k] ? saved[k] : null));
    }),
  );
  const [pickedBank, setPickedBank] = useState<{ i: number; k: number } | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{ i: number; pos: number } | null>(null);
  const lettersAll = useMemo(
    () => items.map((it, i) => shuffle(it.word.replace(/\s+/g, "").split(""), i + 7)),
    [items],
  );
  const { result, send } = useSender(submit);
  const showHint = useContext(TeacherHintContext);
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = useContext(FieldResultsContext);
  const fieldState = (i: number) => (lastFieldAnswered(fieldSubs, i) ? fieldSubs[fieldSubs.length - 1]?.fieldResults?.[i] : undefined);
  const locked = (i: number) =>
    attemptMax > 0 && fieldSubs.length >= attemptMax && fieldState(i) === false;
  const value = slots.map((row) => row.map((ch) => ch ?? "").join(""));
  const ready = slots.every((row, i) => target(i).length > 0 && row.every((ch) => !!ch));
  useAutoSubmit(ready, value, send);

  // Ответ ученика/учителя и сброс — сразу в буквах.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const words = (last?.answer as UnscrambleAnswer | undefined)?.words;
    if (Array.isArray(words)) {
      const next = items.map((it, i) => {
        const len = target(i).length;
        const saved = String(words[i] ?? "");
        return Array.from({ length: len }, (_, k) => (saved[k] ? saved[k] : null));
      });
      setSlots((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } else if (fieldSubs.length === 0) {
      setSlots(items.map((it, i) => Array.from({ length: target(i).length }, () => null)));
      setPickedBank(null);
      setSelectedSlot(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);

  function moveSlot(fromI: number, fromPos: number, toI: number, toPos: number) {
    setSlots((prev) => {
      const next = prev.map((row) => [...row]);
      const ch = next[fromI]?.[fromPos] ?? null;
      if (!ch) return prev;
      const targetCh = next[toI]?.[toPos] ?? null;
      next[fromI][fromPos] = targetCh;
      next[toI][toPos] = ch;
      return next;
    });
    setSelectedSlot(null);
  }

  function placeFromBank(ch: string, i: number, pos: number) {
    setSlots((prev) => prev.map((row, j) => (j === i ? row.map((x, k) => (k === pos ? ch : x)) : row)));
    setPickedBank(null);
    setSelectedSlot(null);
  }

  function removeAt(i: number, pos: number) {
    setSlots((prev) => prev.map((row, j) => (j === i ? row.map((x, k) => (k === pos ? null : x)) : row)));
    setSelectedSlot(null);
  }

  function dropAt(i: number, pos: number, e: React.DragEvent) {
    e.preventDefault();
    try {
      const d = JSON.parse(e.dataTransfer.getData("text/plain")) as { from?: string; i?: number; pos?: number; ch?: string };
      if (d.from === "slot" && typeof d.i === "number" && typeof d.pos === "number") {
        moveSlot(d.i, d.pos, i, pos);
      } else if (d.from === "bank" && d.ch) {
        placeFromBank(String(d.ch), i, pos);
      }
    } catch {}
  }

  function dropToBank(e: React.DragEvent) {
    e.preventDefault();
    try {
      const d = JSON.parse(e.dataTransfer.getData("text/plain")) as { from?: string; i?: number; pos?: number };
      if (d.from === "slot" && typeof d.i === "number" && typeof d.pos === "number") {
        removeAt(d.i, d.pos);
      }
    } catch {}
  }

  return (
    <div>
      <Heading text={p.heading} />
      {items.map((it, i) => {
        const letters = lettersAll[i] ?? [];
        const word = target(i);
        const groups = (correct[i] || items[i]?.word || "").split(/\s+/).filter(Boolean);
        const groupLens = groups.length ? groups.map((g) => g.length) : [word.length];
        let cursor = 0;
        const placed = slots[i].filter(Boolean) as string[];
        return (
          <div key={i} className="mb-5">
            <div className="flex items-center gap-2">
              {it.tip && (
                <p className="text-sm text-ink-soft">
                  {it.tip} <Reveal show={showAnswers}>{correct[i]}</Reveal>
                </p>
              )}
              <AttemptDots
                max={attemptMax}
                used={fieldAttemptCount(fieldSubs, i)}
                states={fieldAttemptStates(fieldSubs, i)}
                correct={showHint ? correct[i] : undefined}
                history={fieldHistory(fieldSubs, i)}
                commentKey={tid("word", i)}
                vertical
              />
            </div>
            <div className={`my-2 flex flex-wrap items-end gap-1 ${locked(i) ? "opacity-60" : ""}`}>
              {groupLens.map((len, g) => (
                <div key={g} className={`flex gap-1 ${g > 0 ? "ml-3" : ""}`}>
                  {Array.from({ length: len }).map((_, k) => {
                    const pos = cursor + k;
                    const ch = slots[i][pos] ?? null;
                    const isSel = selectedSlot?.i === i && selectedSlot?.pos === pos;
                    return (
                      <button
                        key={k}
                        type="button"
                        disabled={locked(i)}
                        draggable={!!ch && !locked(i)}
                        onDragStart={(e) => {
                          if (!ch) return;
                          e.dataTransfer.setData("text/plain", JSON.stringify({ from: "slot", i, pos, ch }));
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragOver={(e) => { if (!locked(i)) e.preventDefault(); }}
                        onDrop={(e) => dropAt(i, pos, e)}
                        onDoubleClick={() => { if (ch && !locked(i)) removeAt(i, pos); }}
                        onClick={() => {
                          if (locked(i)) return;
                          if (pickedBank && pickedBank.i === i) {
                            const bch = letters[pickedBank.k];
                            if (bch) placeFromBank(bch, i, pos);
                            return;
                          }
                          if (ch) {
                            if (selectedSlot?.i === i && selectedSlot.pos === pos) setSelectedSlot(null);
                            else if (selectedSlot) moveSlot(selectedSlot.i, selectedSlot.pos, i, pos);
                            else setSelectedSlot({ i, pos });
                            return;
                          }
                          if (selectedSlot) moveSlot(selectedSlot.i, selectedSlot.pos, i, pos);
                        }}
                        className={`flex h-10 w-8 items-center justify-center rounded border text-sm font-semibold ${
                          isSel ? "ring-2 ring-brand" : ""
                        } ${
                          ch
                            ? "cursor-grab border-brand bg-brand-soft text-brand-strong"
                            : pickedBank?.i === i
                              ? "border-dashed border-brand bg-brand-soft/20 text-ink-soft"
                              : "border-dashed border-hairline bg-white text-ink-soft/30"
                        }`}
                      >
                        {ch || "·"}
                      </button>
                    );
                  })}
                </div>
              ))}
              {(() => { cursor += groupLens.reduce((a, b) => a + b, 0); return null; })()}
            </div>
            <div
              className={`flex min-h-11 flex-wrap gap-1 rounded-lg ${locked(i) ? "opacity-60" : ""}`}
              onDragOver={(e) => { if (!locked(i)) e.preventDefault(); }}
              onDrop={dropToBank}
            >
              {letters.map((ch, k) => {
                const usedCount = placed.filter((x) => x === ch).length;
                const bankCount = letters.filter((x) => x === ch).length;
                const off = usedCount >= bankCount;
                return (
                  <button
                    key={k}
                    type="button"
                    draggable={!locked(i) && !off}
                    onDragStart={(e) => {
                      if (off) return;
                      setPickedBank({ i, k });
                      e.dataTransfer.setData("text/plain", JSON.stringify({ from: "bank", ch, i }));
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    disabled={locked(i) || off}
                    onClick={() => setPickedBank(pickedBank?.i === i && pickedBank.k === k ? null : { i, k })}
                    className={`h-10 w-8 rounded border bg-white text-sm font-semibold transition disabled:opacity-30 ${
                      pickedBank?.i === i && pickedBank.k === k ? "border-brand bg-brand-soft text-brand-strong ring-2 ring-brand" : "border-hairline text-ink hover:border-brand"
                    }`}
                  >
                    {ch}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {!teacher && <Result r={result} />}
    </div>
  );
}

// голосовые ответы: ученик слушает свой через token-путь, учитель — через кабинет
function submissionMediaUrl(id: number): string {
  const m = typeof window !== "undefined" ? window.location.pathname.match(/^\/s\/([^/]+)/) : null;
  return m ? `/api/s/${encodeURIComponent(m[1])}/submissions/${id}/media` : `/api/submissions/${id}/media`;
}

function essayText(value: unknown): string {
  if (typeof value === "string") return value;
  const t = (value as { text?: unknown } | null | undefined)?.text;
  return typeof t === "string" ? t : "";
}

// Старые ответы эссе — обычный текст: превращаем в HTML для редактора.
function essayHtml(value: unknown): string {
  const raw = essayText(value);
  if (!raw) return "";
  if (/<\/?[a-z][^>]*>/i.test(raw)) return raw;
  const escaped = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function Essay({ p, submit, teacher, blockId, studentAnswer, onDraft }: { p: EssayPayload; submit: (a: unknown) => Promise<SubmitResult>; teacher: boolean; blockId?: number; studentAnswer?: unknown; onDraft?: (answer: unknown) => void }) {
  const [text, setText] = useState(() => essayHtml(studentAnswer));
  const applyingRemote = useRef(false);
  const dirty = useRef(false);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const lastTyping = useRef(0);
  const notesKey = blockId ? `valschool-note-${blockId}` : "";
  const [notes, setNotes] = useState(() => (notesKey ? window.localStorage.getItem(notesKey) ?? "" : ""));
  const [notesOpen, setNotesOpen] = useState(false);
  const { result, busy, send } = useSender(submit);
  const fieldSubs = useContext(FieldResultsContext);
  const lastSaved = useRef<string>("");
  const plain = htmlToText(text);
  const chars = Array.from(plain).length;
  const words = plain.trim() ? plain.trim().split(/\s+/).length : 0;
  useEffect(() => {
    const remote = essayHtml(studentAnswer);
    if (remote && remote !== text) {
      // не затираем текст, который человек прямо сейчас печатает:
      // при одновременной работе каждый сохраняет своё, без потери букв
      const focused = !!areaRef.current && !!document.activeElement && areaRef.current.contains(document.activeElement);
      const justTyped = Date.now() - lastTyping.current < 1500;
      if (focused || justTyped) return;
      applyingRemote.current = true;
      setText(remote);
    }
    // Пустой studentAnswer не должен очищать уже набранный текст: при
    // перезагрузке комнаты fieldSubs на мгновение пустой, и эссе исчезало.
    // Сброс ответов приходит через resetAt и пересоздание компонента.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentAnswer, fieldSubs.length]);

  useEffect(() => {
    if (!onDraft) return;
    if (!dirty.current) return;
    if (applyingRemote.current) {
      applyingRemote.current = false;
      return;
    }
    // не отправляем пустой черновик: он затирал текст у второй стороны
    if (!text || !htmlToText(text).trim()) return;
    const timer = window.setTimeout(() => onDraft(text), 180);
    return () => window.clearTimeout(timer);
  }, [text, teacher, onDraft]);
  const updateNotes = (value: string) => {
    setNotes(value);
    if (notesKey) window.localStorage.setItem(notesKey, value);
  };
  return (
    <div>
      <Heading text={p.heading} />
      {p.prompt && <div className="mb-2 whitespace-pre-wrap text-sm"><Html html={p.prompt} /></div>}
      {p.image && <img loading="lazy" decoding="async" src={p.image} alt="" className="mb-3 max-h-80 w-full rounded-lg object-contain" />}
      <div className="mb-1 flex items-center justify-between text-xs text-ink-soft">
        <span>Символов: {chars} · Слов: {words}</span>
        <button
          type="button"
          onClick={() => setNotesOpen((v) => !v)}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-medium ${notesOpen ? "bg-brand-soft text-brand-strong" : "hover:bg-page"}`}
        >
          <StickyNote size={13} /> Заметки
        </button>
      </div>
      {notesOpen && (
        <textarea
          rows={3}
          value={notes}
          onChange={(e) => updateNotes(e.target.value)}
          placeholder="Заметки к заданию…"
          className="mb-2 w-full rounded-lg border border-hairline bg-[#fffdf3] px-2.5 py-2 text-sm focus:border-brand focus:outline-none"
        />
      )}
      <div
        ref={areaRef}
        className="rounded-lg border border-hairline bg-white focus-within:border-brand [&_.rich-text]:border-0"
      >
        <RichTextEditor
          value={text}
          onChange={(html) => { dirty.current = true; lastTyping.current = Date.now(); setText(html); }}
          onBlur={(html) => {
            const plainText = htmlToText(html).trim();
            if (teacher || !plainText || busy) return;
      // сохраняем без кнопки: в «Заметках» — просто пишете текст
            if (lastSaved.current !== plainText) {
              lastSaved.current = plainText;
              void send({ text: html });
            }
          }}
          placeholder="Напишите что-нибудь…"
          minHeight={180}
        />
      </div>
    </div>
  );
}

function Voice({ p, uploadVoice, teacher, teacherSubmissions }: { p: VoicePayload; uploadVoice: (b: Blob) => Promise<void>; teacher: boolean; teacherSubmissions?: Submission[] }) {
  const fieldSubs = useContext(FieldResultsContext);
  const latest = teacherSubmissions?.at(-1) ?? fieldSubs.at(-1);
  // в проверке учителя сразу отдаём mp3: тогда и родная кнопка «Скачать»
  // в аудиоплеере сохраняет mp3, а не webm
  const reviewMode = teacher || teacherSubmissions !== undefined;
  const mediaURL = latest ? submissionMediaUrl(latest.id) + (reviewMode ? "?format=mp3" : "") : "";
  return (
    <div>
      <Heading text={p.heading} />
      {p.prompt && <div className="mb-2 whitespace-pre-wrap text-sm"><Html html={p.prompt} /></div>}
      {latest ? (
        <div className="mb-3 rounded-lg border border-hairline bg-page px-3 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm text-ink-soft">Ответ ученика · попытка {latest.attempt ?? "—"}</p>
            {reviewMode && (
              <a
                href={mediaURL}
                download={`answer-${latest.id}.mp3`}
                className="shrink-0 rounded-lg border border-hairline px-2.5 py-1 text-xs font-semibold text-ink-soft hover:border-brand hover:text-ink"
              >
                Скачать MP3
              </a>
            )}
          </div>
          <audio controls src={mediaURL} className="w-full" />
        </div>
      ) : (
        <p className="mb-3 rounded-lg border border-dashed border-hairline bg-page px-3 py-4 text-sm text-ink-soft">
          Записи пока нет (до {p.seconds} сек). После записи ответ появится у ученика и учителя без обновления.
        </p>
      )}
      <VoiceRecorder maxSeconds={p.seconds} onSubmit={uploadVoice} />
    </div>
  );
}

function DragWordImage({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
  teacherSubmissions,
}: {
  p: DragWordImagePayload;
  answer: unknown;
  submit: (a: unknown, focus?: number) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const words = p.words ?? [];
  const images = p.images ?? [];
  const correct = ((answer as DragWordImageAnswer | undefined)?.map ?? []) as number[];
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = teacher ? (teacherSubmissions ?? []) : useContext(FieldResultsContext);
  const [ans, setAns] = useState<number[]>(() => words.map(() => -1));
  const [dragWord, setDragWord] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [flashing, setFlashing] = useState<number[]>([]);
  const { result, send } = useSender(submit);

  // Поле здесь — картинка: у каждой свои попытки, точки и «закрыто/не закрыто».
  // Ответ — массив «слово → картинка», поэтому попытку по картинке считаем по тому,
  // какие слова на ней стоят (или если она была в фокусе отправки).
  const sigOf = (arr: number[], ii: number) =>
    arr.map((img, wi) => (img === ii ? wi : -1)).filter((wi) => wi >= 0).join(",");
  const attempts = (ii: number) => {
    let n = 0;
    let prev = "";
    for (const s of fieldSubs) {
      const sig = sigOf(mapOf(s.answer) ?? [], ii);
      if (sig !== prev || s.focusField === ii) n++;
      prev = sig;
    }
    return n;
  };
  const states = (ii: number) => {
    const out: (boolean | undefined)[] = [];
    let prev = "";
    for (const s of fieldSubs) {
      const sig = sigOf(mapOf(s.answer) ?? [], ii);
      if (sig && (sig !== prev || s.focusField === ii)) out.push(s.fieldResults?.[ii]);
      if (sig) prev = sig;
    }
    return out;
  };
  const lastAnswerMap = (() => {
    const last = fieldSubs[fieldSubs.length - 1];
    return Array.isArray(last?.answer) ? (last.answer as number[]) : null;
  })();
  const fieldState = (ii: number) => {
    if (!lastAnswerMap || sigOf(lastAnswerMap, ii) === "") return undefined;
    return fieldSubs[fieldSubs.length - 1]?.fieldResults?.[ii];
  };
  const solved = (ii: number) => fieldState(ii) === true;
  // Попытки исчерпаны: верное слово подставляет сервер, поле закрывается (как в 1.3).
  const exhausted = (ii: number) => attemptMax > 0 && attempts(ii) >= attemptMax && fieldState(ii) === false && !solved(ii);
  const locked = (ii: number) => solved(ii) || exhausted(ii);

  // Ответ хранится как массив «слово → картинка» (старые — объектом {map}).
  const mapOf = (a: unknown): number[] | null => {
    if (Array.isArray(a)) return a as number[];
    const m = (a as DragWordImageAnswer | undefined)?.map;
    return Array.isArray(m) ? m : null;
  };
  const lastSub = fieldSubs[fieldSubs.length - 1];
  const lastMap = mapOf(lastSub?.answer);
  const hasResults = Array.isArray(lastSub?.fieldResults);

  // Неверная подстановка не остаётся (как в 1.3): в поле показываем только верное
  // слово, а если попытки кончились — автоматически подставленное сервером.
  const wordsAt = (ii: number): string[] => {
    if (!hasResults) {
      // до первой отправки — локальный выбор
      return words.filter((_, wi) => ans[wi] === ii);
    }
    if (lastMap) return words.filter((_, wi) => lastMap[wi] === ii);
    return [];
  };
  const usedValues = new Set<string>();
  for (let ii = 0; ii < images.length; ii++) for (const w of wordsAt(ii)) usedValues.add(w);

  // Мигание — только на новую неверную попытку по этой картинке.
  const lastSubId = lastSub?.id;
  useEffect(() => {
    if (!lastSub || !Array.isArray(lastSub.fieldResults)) {
      setFlashing([]);
      return;
    }
    const arr = mapOf(lastSub.answer) ?? [];
    const prev = fieldSubs[fieldSubs.length - 2];
    const prevArr = mapOf(prev?.answer) ?? [];
    const focus = typeof lastSub.focusField === "number" ? lastSub.focusField : -1;
    const bad = lastSub.fieldResults
      .map((ok, ii) => {
        if (ok !== false) return -1;
        // картинка: попытка была, если поменялось слово на ней или она в фокусе
        const changed = arr.some((img, wi) => img === ii && prevArr[wi] !== ii);
        return ii === focus || changed ? ii : -1;
      })
      .filter((ii) => ii >= 0);
    if (!bad.length) return;
    setFlashing(bad);
    const timer = setTimeout(() => setFlashing([]), 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSubId]);

  // Ответ ученика/учителя и сброс — сразу в полях.
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const m = mapOf(last?.answer);
    if (m) {
      setAns((prev) => (JSON.stringify(prev) === JSON.stringify(m) ? prev : m));
    } else if (fieldSubs.length === 0) {
      setAns((prev) => (prev.some((x) => x >= 0) ? prev.map(() => -1) : prev));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);

  function assign(wi: number, ii: number) {
    if (locked(ii)) return;
    const base = words.map((_, j) => {
      if (hasResults && lastMap) {
        const at = lastMap[j];
        if (at >= 0 && locked(at)) return at;
        return -1;
      }
      return ans[j];
    });
    const next = base.map((x, j) => (j === wi ? ii : x));
    setAns(next);
    setPicked(null);
    setDragWord(null);
    send(next, ii);
  }

  function unassign(wi: number) {
    const base = words.map((_, j) => {
      if (hasResults && lastMap) {
        const at = lastMap[j];
        if (at >= 0 && locked(at)) return at;
        return -1;
      }
      return ans[j];
    });
    base[wi] = -1;
    setAns(base);
    setPicked(null);
    setDragWord(null);
    send(base);
  }

  return (
    <div>
      <Heading text={p.heading} />
      <div className="sticky top-[var(--bank-top,64px)] z-20 -mx-1 mb-3 rounded-xl bg-page/80 px-3 py-2.5 backdrop-blur">
        <div className="flex flex-wrap gap-2" data-target-id={tid("bank")} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const raw = e.dataTransfer.getData("text/plain"); if (raw.startsWith("placed:")) { const wi = Number(raw.slice(7)); if (Number.isFinite(wi)) unassign(wi); } }}>
          {words.map((w, wi) => {
            const off = usedValues.has(w);
            return (
              <button
                key={wi}
                data-target-id={tid("word", wi)}
                draggable={!off}
                onDragStart={(e) => {
                  if (off) return;
                  setDragWord(wi);
                  setDragging(wi);
                  e.dataTransfer.setData("text/plain", String(wi));
                  e.dataTransfer.effectAllowed = "copy";
                  e.dataTransfer.setDragImage(e.currentTarget, 20, 20);
                }}
                onDragEnd={() => setDragging(null)}
                onClick={() => { if (!off) setPicked(picked === wi ? null : wi); }}
                disabled={off}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm ${
                  off
                    ? "border-dashed border-hairline bg-page text-ink-soft/70"
                    : dragging === wi
                      ? "border-dashed border-brand/50 bg-brand-soft/40 opacity-70"
                      : picked === wi
                        ? "border-brand bg-brand-soft"
                        : "cursor-grab border-hairline bg-white active:cursor-grabbing"
                }`}
              >
                <Dots />
                <span><Html html={w} /></span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {images.map((url, ii) => {
          const wordsHere = wordsAt(ii);
          const lockedHere = locked(ii);
          const flash = flashing.includes(ii);
          return (
            <div
              key={ii}
              data-target-id={tid("image", ii)}
              onDragOver={(e) => { if (!lockedHere) e.preventDefault(); }}
              onDrop={(e) => {
                e.preventDefault();
                if (lockedHere) return;
                const raw = e.dataTransfer.getData("text/plain");
                const wi = raw.startsWith("placed:") ? Number(raw.slice(7)) : raw !== "" ? Number(raw) : dragWord;
                if (wi === null || Number.isNaN(wi) || wi < 0) return;
                assign(wi, ii);
              }}
              onClick={() => {
                if (picked === null || lockedHere) return;
                if (usedValues.has(words[picked] ?? "")) return;
                assign(picked, ii);
              }}
              className={`cursor-pointer rounded-lg border p-1.5 ${
                flash ? "border-red-300 field-flash-wrong" : lockedHere ? "border-emerald-400" : "border-hairline"
              }`}
            >
              <img loading="lazy" decoding="async" src={url} alt="" className="mb-1 aspect-square w-full rounded bg-white object-contain" />
              <AnswerHint className="block w-full" text={showHint ? words.filter((_, wi) => correct[wi] === ii).join(", ") : undefined}>
              <div className="flex min-h-8 items-center justify-between gap-1 rounded-lg border border-hairline bg-white px-2 py-1" data-target-id={tid("slot", ii)}>
                <span className="flex min-w-0 flex-wrap gap-1">
                  {wordsHere.map((w) => {
                    const wi = words.indexOf(w);
                    return (
                      <button
                        key={`w-${wi}`}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/plain", `placed:${wi}`);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className="cursor-grab rounded-md border border-brand/30 bg-brand-soft px-1.5 py-0.5 text-xs font-semibold text-brand-strong active:cursor-grabbing"
                      >
                        {w}
                      </button>
                    );
                  })}
                </span>
                <AttemptDots
                  max={attemptMax}
                  used={attempts(ii)}
                  states={states(ii)}
                  history={fieldHistory(fieldSubs, ii)}
                  commentKey={tid("image", ii)}
                  vertical
                />
              </div>
              </AnswerHint>
              {showAnswers && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {words.map((w, wi) => (correct[wi] === ii ? <span key={wi} className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">{w}</span> : null))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!teacher && <Result r={result} />}
    </div>
  );
}

function EnterWordImage({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
}: {
  p: EnterWordImagePayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const [ans, setAns] = useState<string[]>(() =>
    studentAnswer !== undefined && Array.isArray(studentAnswer)
      ? (studentAnswer as string[]).map((x) => String(x ?? ""))
      : (p.images ?? []).map(() => ""),
  );
  const { result, busy, send } = useSender(submit);
  const correct = ((answer as EnterWordImageAnswer | undefined)?.answers ?? []) as string[][];
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = useContext(FieldResultsContext);
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const a = last?.answer;
    if (Array.isArray(a)) {
      const next = (a as unknown[]).map((x) => String(x ?? ""));
      setAns((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } else if (fieldSubs.length === 0) {
      setAns((prev) => (prev.some(Boolean) ? (p.images ?? []).map(() => "") : prev));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);
  useAutoSubmit(ans.every(Boolean), ans, send);
  return (
    <div>
      <Heading text={p.heading} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {(p.images ?? []).map((url, i) => (
          <div key={i} className="rounded-lg border border-hairline p-1.5">
            <img loading="lazy" decoding="async" src={url} alt="" data-target-id={tid("image", i)} className="mb-1 h-28 w-full rounded object-cover" />
            <AnswerHint text={showHint ? (correct[i] ?? []).join(" / ") : undefined} className="block w-full">
            <div className="flex items-center gap-1" data-target-id={tid("slot", i)}>
              <input value={ans[i]} onChange={(e) => setAns((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))} className="w-full rounded border border-hairline px-1.5 py-0.5 text-sm" />
              <AttemptDots max={attemptMax} used={0} vertical />
            </div>
            </AnswerHint>
            <Reveal show={showAnswers}>{correct[i]?.join(" / ")}</Reveal>
          </div>
        ))}
      </div>
    </div>
  );
}

function SelectWordImage({
  p,
  answer,
  submit,
  teacher,
  showAnswers,
  studentAnswer,
  teacherSubmissions,
}: {
  p: SelectWordImagePayload;
  answer: unknown;
  submit: (a: unknown) => Promise<SubmitResult>;
  teacher: boolean;
  showAnswers: boolean;
  studentAnswer?: unknown;
  teacherSubmissions?: Submission[];
}) {
  const tid = useTargetId();
  const showHint = useContext(TeacherHintContext);
  const [ans, setAns] = useState<number[]>(() =>
    studentAnswer !== undefined && Array.isArray(studentAnswer)
      ? (studentAnswer as number[]).map((x) => Number(x))
      : (p.images ?? []).map(() => -1),
  );
  const { result, busy, send } = useSender(submit);
  const correct = ((answer as SelectWordImageAnswer | undefined)?.correct ?? []) as number[];
  const attemptMax = useContext(FieldAttemptsContext);
  const fieldSubs = teacher ? (teacherSubmissions ?? []) : useContext(FieldResultsContext);
  useEffect(() => {
    const last = fieldSubs[fieldSubs.length - 1];
    const a = last?.answer;
    if (Array.isArray(a)) {
      const next = (a as unknown[]).map((x) => Number(x));
      setAns((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } else if (fieldSubs.length === 0) {
      setAns((prev) => (prev.some((x) => x >= 0) ? (p.images ?? []).map(() => -1) : prev));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldSubs.length]);
  useAutoSubmit(ans.every((x) => x >= 0), ans, send);
  return (
    <div>
      <Heading text={p.heading} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {(p.images ?? []).map((url, i) => (
          <div key={i} className="rounded-lg border border-hairline p-1.5">
            <img loading="lazy" decoding="async" src={url} alt="" data-target-id={tid("image", i)} className="mb-1 h-28 w-full rounded object-cover" />
            <AnswerHint text={showHint ? (p.items[i]?.options ?? [])[correct[i]] : undefined} className="block w-full">
            <div className="flex items-center gap-1" data-target-id={tid("slot", i)}>
              <select value={ans[i]} onChange={(e) => setAns((prev) => prev.map((x, j) => (j === i ? Number(e.target.value) : x)))} className="w-full rounded border border-hairline px-1 py-0.5 text-sm">
                <option value={-1} disabled hidden />
                {(p.items[i]?.options ?? []).map((o, k) => <option key={k} value={k}>{o}{showAnswers && correct[i] === k ? " ✓" : ""}</option>)}
              </select>
              <AttemptDots max={attemptMax} used={fieldAttemptCount(fieldSubs, i)} states={fieldAttemptStates(fieldSubs, i)} total={(p.items[i]?.options ?? []).length} correct={showHint ? (p.items[i]?.options ?? [])[correct[i]] : undefined} history={fieldHistory(fieldSubs, i)} commentKey={tid("slot", i)} vertical />
            </div>
            </AnswerHint>
            <Reveal show={showAnswers}>{(p.items[i]?.options ?? [])[correct[i]]}</Reveal>
          </div>
        ))}
      </div>
    </div>
  );
}
