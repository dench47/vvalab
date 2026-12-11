// Урок в зоне ученика: контент + задания с попытками, таймер лимита
// (если задан), прогресс и итоговая карточка с переходом к следующему уроку.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CheckCircle2, Link2, Timer } from "lucide-react";
import { api, ApiError } from "../api";
import ExpiredLink from "../components/student/ExpiredLink";
import type {
  AudioPayload,
  Block,
  GalleryPayload,
  Lesson,
  LinkPayload,
  StudentLessonInfo,
  StudentOverview,
  Submission,
  TextPayload,
  VideoPayload,
  WordlistPayload,
} from "../types";
import Html from "../components/Html";
import TaskView, { type SubmitResult } from "../components/student/TaskViews";
import { sectionTitle } from "../components/blocks/payloads";
import { videoEmbed } from "../components/blocks/media";

type LessonData = {
  lesson: Lesson;
  blocks: Block[];
  submissions: Submission[];
  startedAt?: string; // момент первого открытия (точка отсчёта таймера)
};

const TASK_TYPES = new Set([
  "test", "true_false", "cloze", "word_bank", "sentence", "text_order", "match_words", "columns",
  "unscramble", "drag_word_image", "enter_word_image", "select_word_image", "essay", "voice",
]);
const PROMPT_TYPES = new Set(["image_stack", "carousel", "article", "text", "gif"]);
// типы, у которых условие не повторяется внутри самого задания
const EXTERNAL_QUESTION_TYPES = new Set(["test", "true_false", "select_word_image", "enter_word_image", "drag_word_image", "essay", "voice"]);

type BlockGroup = { prompts: Block[]; questions: Block[] } | { single: Block };

// Склеиваем «условие + вопросы» в один учебный разворот: условие слева, вопросы справа.
function buildBlockGroups(blocks: Block[]): BlockGroup[] {
  const out: BlockGroup[] = [];
  let i = 0;
  while (i < blocks.length) {
    const left = blocks[i];
    const next = blocks[i + 1];
    if (!sectionTitle(left) && next && !sectionTitle(next) && next.splitWithPrev) {
      const questions: Block[] = [next];
      let j = i + 2;
      while (j < blocks.length && !sectionTitle(blocks[j]) && blocks[j].splitWithPrev) {
        questions.push(blocks[j]);
        j++;
      }
      out.push({ prompts: [left], questions });
      i = j;
      continue;
    }
    out.push({ single: left });
    i++;
  }
  return out;
}

function splitLessonSections(blocks: Block[]): { title: string; blocks: Block[] }[] {
  const out: { title: string; blocks: Block[] }[] = [];
  let cur: { title: string; blocks: Block[] } = { title: "Section 1", blocks: [] };
  let started = false;
  for (const b of blocks) {
    const title = sectionTitle(b);
    if (title) {
      if (started || cur.blocks.length) out.push(cur);
      cur = { title, blocks: [] };
      started = true;
      continue;
    }
    cur.blocks.push(b);
  }
  out.push(cur);
  return out.length ? out : [{ title: "Section 1", blocks: [] }];
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const mm = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${mm(m)}:${mm(ss)}` : `${m}:${mm(ss)}`;
}

export default function StudentLesson() {
  const { token, id } = useParams();
  const [data, setData] = useState<LessonData | null>(null);
  const [overview, setOverview] = useState<StudentOverview | null>(null);
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [sectionIdx, setSectionIdx] = useState(0);

  useEffect(() => {
    setData(null);
    deadline.current = 0;
    api
      .get<LessonData>(`/api/s/${token}/lessons/${id}`)
      .then((d) => setData({ ...d, blocks: d.blocks.filter((b) => !b.hidden) }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setExpired(true);
        else setError(e.message);
      });
    // обзор нужен для названия курса и «следующего урока»
    api
      .get<StudentOverview>(`/api/s/${token}/me`)
      .then(setOverview)
      .catch(() => setOverview(null));
  }, [token, id]);

  // таймер урока: тикаем раз в секунду, считаем от серверного startedAt,
  // чтобы перезагрузка страницы не сбрасывала остаток
  const limit = data?.lesson.timeLimitSec ?? 0;
  const [now, setNow] = useState(Date.now());
  const deadline = useRef(0);
  useEffect(() => {
    if (limit <= 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [limit]);

  if (expired) return <ExpiredLink />;

  if (data === null) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 text-center">
        <div>
          <Link2 className="text-ink-soft" size={36} />
          <p className="mt-3 text-ink-soft">{error || "Загружаем…"}</p>
          <Link to={`/s/${token}`} className="mt-4 inline-block text-sm text-sky-600 hover:underline">
            ← к моим занятиям
          </Link>
        </div>
      </div>
    );
  }

  if (limit > 0 && data.startedAt && deadline.current === 0) {
    deadline.current = new Date(data.startedAt).getTime() + limit * 1000;
  }
  const lessonSections = splitLessonSections(data.blocks);
  const currentSection = lessonSections[Math.min(sectionIdx, lessonSections.length - 1)] ?? lessonSections[0];
  const remaining = deadline.current > 0 ? (deadline.current - now) / 1000 : Infinity;
  const timeUp = deadline.current > 0 && remaining <= 0;

  function guardTime(): boolean {
    if (timeUp) {
      setError("время на урок вышло — ответы больше не принимаются");
      return false;
    }
    return true;
  }

  // попытки по заданиям: блок → сабмиссии по порядку
  const byBlock = new Map<number, Submission[]>();
  for (const s of data.submissions) {
    const list = byBlock.get(s.blockId) ?? [];
    list.push(s);
    byBlock.set(s.blockId, list);
  }
  const isAnswerOnly = (b: Block) => b.type === "essay" && (b.payload as { answerOnly?: boolean })?.answerOnly === true;
  const tasks = data.blocks.filter((b) => TASK_TYPES.has(b.type) && !isAnswerOnly(b));

  // статус задания: todo | retry (попытки остались) | ok | fail | check
  function blockStatus(b: Block): "todo" | "retry" | "ok" | "fail" | "check" {
    const attempts = byBlock.get(b.id) ?? [];
    const max = b.maxAttempts ?? 1;
    if (attempts.length === 0) return "todo";
    if (attempts.some((s) => s.status === "auto_ok" || s.status === "graded")) return "ok";
    if (attempts.some((s) => s.status === "pending")) return "check";
    if (max > 0 && attempts.length >= max) return "fail";
    return "retry";
  }

  // сквозная нумерация заданий урока
  const taskNum = new Map<number, number>();
  let n = 0;
  for (const b of data.blocks) if (TASK_TYPES.has(b.type) && !isAnswerOnly(b)) taskNum.set(b.id, ++n);

  const statuses = tasks.map((b) => blockStatus(b));
  const doneCount = statuses.filter((st) => st !== "todo" && st !== "retry").length;
  const allDone = tasks.length > 0 && statuses.every((st) => st !== "todo" && st !== "retry");
  const stats = {
    ok: statuses.filter((st) => st === "ok").length,
    fail: statuses.filter((st) => st === "fail").length,
    check: statuses.filter((st) => st === "check").length,
  };

  // плоский список уроков ученика → курс текущего и следующий урок
  const flat: { lesson: StudentLessonInfo; course: string }[] = [];
  let courseTitle = "";
  for (const c of overview?.courses ?? []) {
    for (const m of c.modules) {
      for (const l of m.lessons) {
        if (l.id === data.lesson.id) courseTitle = c.title;
        flat.push({ lesson: l, course: c.title });
      }
    }
  }
  for (const l of overview?.soloLessons ?? []) flat.push({ lesson: l, course: "Отдельные задания" });
  const curIdx = flat.findIndex((f) => f.lesson.id === data.lesson.id);
  const next = curIdx >= 0 ? flat[curIdx + 1] : undefined;

  function scrollToTask(target: string) {
    document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function nextAction(blockID: number) {
    const i = tasks.findIndex((b) => b.id === blockID);
    if (i >= 0 && i < tasks.length - 1) {
      return () => scrollToTask(`task-${taskNum.get(tasks[i + 1].id)}`);
    }
    if (i === tasks.length - 1) return () => scrollToTask("lesson-summary");
    return undefined;
  }

  async function submitAnswer(blockID: number, answer: unknown): Promise<SubmitResult> {
    if (!guardTime()) throw new Error("время на урок вышло");
    const res = await api.post<{ status: string; ok?: boolean; correct?: unknown }>(
      `/api/s/${token}/blocks/${blockID}/submit`,
      { answer },
    );
    // локально запоминаем отправленное, чтобы заблокировать задание
    setData((prev) =>
      prev
        ? {
            ...prev,
            submissions: [
              ...prev.submissions,
              {
                id: -1,
                studentId: -1,
                lessonId: Number(id),
                blockId: blockID,
                attempt: 1,
                answer,
                status: res.status,
                score: null,
                teacherComment: null,
                createdAt: new Date().toISOString(),
                checkedAt: null,
              } as unknown as Submission,
            ],
          }
        : prev,
    );
    return res;
  }

  async function uploadVoice(blockID: number, audio: Blob): Promise<void> {
    if (!guardTime()) throw new Error("время на урок вышло");
    const form = new FormData();
    const ext = audio.type.includes("mp4") ? "m4a" : audio.type.includes("ogg") ? "ogg" : "webm";
    form.append("audio", audio, `rec.${ext}`);
    const res = await api.upload<{ status: string }>(`/api/s/${token}/blocks/${blockID}/voice`, form);
    addLocalSubmission(blockID, {}, res.status);
  }

  // фото письменной работы: текст (если написан) + файл одним запросом
  async function uploadPhoto(blockID: number, text: string, photo: File): Promise<void> {
    if (!guardTime()) throw new Error("время на урок вышло");
    const form = new FormData();
    form.append("text", text);
    form.append("photo", photo, photo.name);
    const res = await api.upload<{ status: string }>(`/api/s/${token}/blocks/${blockID}/open`, form);
    addLocalSubmission(blockID, { text }, res.status);
  }

  function addLocalSubmission(blockID: number, answer: unknown, status: string) {
    setData((prev) =>
      prev
        ? {
            ...prev,
            submissions: [
              ...prev.submissions,
              {
                id: -1,
                studentId: -1,
                lessonId: Number(id),
                blockId: blockID,
                attempt: 1,
                answer,
                status,
                score: null,
                teacherComment: null,
                createdAt: new Date().toISOString(),
                checkedAt: null,
              } as unknown as Submission,
            ],
          }
        : prev,
    );
  }

  const pct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;

  return (
    <div className="min-h-screen bg-page">
      <header className="sticky top-0 z-20 border-b border-hairline bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <Link
                to={`/s/${token}`}
                className="flex items-center gap-1 text-sm font-medium text-ink-soft hover:text-brand-strong"
              >
                <ArrowLeft size={15} /> Мои занятия
              </Link>
              {courseTitle && (
                <p className="mt-0.5 truncate text-xs font-semibold uppercase tracking-wide text-ink-soft/80">
                  {courseTitle}
                </p>
              )}
              <h1 className="mt-0.5 truncate text-xl font-bold tracking-tight sm:text-2xl">
                {data.lesson.title}
              </h1>
            </div>
            {limit > 0 && (
              <div
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 font-bold tabular-nums ${
                  timeUp
                    ? "border-red-200 bg-red-50 text-danger"
                    : remaining < 300
                      ? "border-red-200 bg-red-50 text-danger"
                      : "border-hairline bg-page"
                }`}
                title="лимит времени на урок"
              >
                <Timer size={15} />
                {timeUp ? "время вышло" : fmt(remaining)}
              </div>
            )}
            {tasks.length > 0 && (
              <div className="flex shrink-0 items-center gap-2.5 rounded-full border border-hairline bg-page px-3 py-1.5">
                <span className="text-sm font-bold">{doneCount}/{tasks.length}</span>
                <span className="h-2 w-16 overflow-hidden rounded-full bg-hairline sm:w-24">
                  <span
                    className={`block h-full rounded-full transition-all duration-500 ${
                      allDone ? "bg-emerald-500" : "bg-brand"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:py-8">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_288px]">
        <div className="min-w-0 space-y-4">
        {timeUp && (
          <div className="rounded-card border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-danger">
            Время на урок вышло — ответы больше не принимаются. Отправленное видно ниже.
          </div>
        )}
        <section className="rounded-[18px] border border-hairline bg-white px-4 py-5 sm:px-7 sm:py-6">
        <h2 className="text-2xl font-black leading-9">{currentSection.title}</h2>
        <div className="mt-4 space-y-6">
        {buildBlockGroups(currentSection.blocks).map((group) => {
          if ("single" in group) {
            const block = group.single;
            const sec = sectionTitle(block);
            if (sec) {
              return (
                <h2 key={block.id} className="scroll-mt-28 pt-2 text-2xl font-black leading-10">
                  {sec}
                </h2>
              );
            }
            return TASK_TYPES.has(block.type) ? (
              <div key={block.id} id={`task-${taskNum.get(block.id)}`} className="scroll-mt-28">
                <TaskView
                  block={block}
                  index={taskNum.get(block.id)}
                  submissions={byBlock.get(block.id) ?? []}
                  submit={(answer) => submitAnswer(block.id, answer)}
                  checkAnswer={(answer, opts) => api.post(`/api/s/${token}/blocks/${block.id}/check`, { answer, ...opts })}
                  uploadVoice={(audio) => uploadVoice(block.id, audio)}
                  uploadPhoto={(text, photo) => uploadPhoto(block.id, text, photo)}
                  onNext={nextAction(block.id)}
                  flat
                />
              </div>
            ) : (
              <ContentView key={block.id} block={block} />
            );
          }
          const promptBlock = group.prompts[group.prompts.length - 1];
          return (
            <section key={`set-${group.prompts[0].id}`} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <aside className="sticky top-4 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-card border border-hairline bg-white p-3 [&_img]:!h-auto [&_img]:!w-full [&_img]:!max-w-none [&_img]:!object-contain">
                {group.prompts.map((b) => <ContentView key={b.id} block={b} />)}
              </aside>
              <div className="max-h-[calc(100vh-6rem)] space-y-4 overflow-y-auto pr-2">
                {group.questions.map((b) => (
                  <div key={b.id} id={`task-${taskNum.get(b.id)}`} className="scroll-mt-28">
                    <TaskView
                      block={b}
                      index={taskNum.get(b.id)}
                      submissions={byBlock.get(b.id) ?? []}
                      submit={(answer) => submitAnswer(b.id, answer)}
                      checkAnswer={(answer, opts) => api.post(`/api/s/${token}/blocks/${b.id}/check`, { answer, ...opts })}
                      uploadVoice={(audio) => uploadVoice(b.id, audio)}
                      uploadPhoto={(text, photo) => uploadPhoto(b.id, text, photo)}
                      onNext={nextAction(b.id)}
                      flat
                    />
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        </div>
        </section>
        {currentSection.blocks.length === 0 && (
          <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
            Урок пока пустой.
          </p>
        )}

        {allDone && (
          <section
            id="lesson-summary"
            className="scroll-mt-28 rounded-card border border-emerald-200 bg-white p-6 text-center sm:p-8"
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 size={30} className="text-emerald-600" />
            </div>
            <h2 className="mt-3 text-xl font-bold tracking-tight sm:text-2xl">Урок пройден!</h2>
            <p className="mt-1 text-sm text-ink-soft">Все задания отправлены — так держать!</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {stats.ok > 0 && (
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-medium text-emerald-700">
                  {stats.ok} верно
                </span>
              )}
              {stats.fail > 0 && (
                <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-danger">
                  {stats.fail} с ошибками
                </span>
              )}
              {stats.check > 0 && (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-700">
                  {stats.check} на проверке у учителя
                </span>
              )}
            </div>
            <div className="mt-5 flex flex-col items-center justify-center gap-2 sm:flex-row">
              {next && (
                <Link
                  to={`/s/${token}/lessons/${next.lesson.id}`}
                  className="flex w-full items-center justify-center gap-1.5 rounded-card bg-brand px-5 py-2.5 font-semibold text-white hover:bg-brand-strong sm:w-auto"
                >
                  Следующий урок <ArrowRight size={16} />
                </Link>
              )}
              <Link
                to={`/s/${token}`}
                className="flex w-full items-center justify-center gap-1.5 rounded-card border border-hairline px-5 py-2.5 font-semibold hover:border-brand sm:w-auto"
              >
                <ArrowLeft size={16} /> Мои занятия
              </Link>
            </div>
            {next && (
              <p className="mt-2 truncate text-sm text-ink-soft">Далее: «{next.lesson.title}»</p>
            )}
          </section>
        )}
        </div>
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-card border border-hairline bg-white p-3">
            <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Разделы</p>
            <div className="space-y-1">
              {lessonSections.map((s, i) => (
                <button
                  key={`${s.title}-${i}`}
                  onClick={() => setSectionIdx(i)}
                  className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm ${i === Math.min(sectionIdx, lessonSections.length - 1) ? "bg-brand-soft/50 font-semibold text-brand-strong" : "hover:bg-page"}`}
                >
                  {s.title || `Раздел ${i + 1}`}
                </button>
              ))}
            </div>
          </div>
        </aside>
        </div>
      </main>
    </div>
  );
}

function ContentView({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
    case "article":
    case "note": {
      const p = block.payload as TextPayload;
      return (
        <div className="rounded-card border border-hairline bg-white p-5">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          <Html html={p.body} className="block leading-relaxed" />
        </div>
      );
    }
    case "image_stack":
    case "carousel": {
      const p = block.payload as GalleryPayload;
      return (
        <div className="space-y-3">
          {p.heading && <p className="font-bold">{p.heading}</p>}
          {(p.items ?? []).map((it, i) => (
            <figure key={i} className="rounded-card border border-hairline bg-white p-3">
              <img loading="lazy" decoding="async" src={it.url} alt={it.caption || ""} className="w-full rounded-card" />
              {it.caption && <figcaption className="mt-2 text-center text-sm text-ink-soft">{it.caption}</figcaption>}
            </figure>
          ))}
        </div>
      );
    }
    case "gif": {
      const p = block.payload as { heading?: string; items: { url: string }[] };
      return (
        <div className="space-y-3">
          {p.heading && <p className="font-bold">{p.heading}</p>}
          {(p.items ?? []).map((it, i) => <img loading="lazy" decoding="async" key={i} src={it.url} alt="" className="w-full rounded-card" />)}
        </div>
      );
    }
    case "audio": {
      const p = block.payload as AudioPayload;
      return (
        <div className="rounded-card border border-hairline bg-white p-5">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          {(p.clips ?? []).map((c, i) => (
            <div key={i} className="mb-3">
              {c.title && <p className="mb-1 text-sm font-medium">{c.title}</p>}
              <audio controls src={c.url} className="w-full" />
              {c.script && c.showScript && <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink-soft">{c.script}</p>}
            </div>
          ))}
        </div>
      );
    }
    case "link":
    case "embed": {
      const p = block.payload as LinkPayload;
      return (
        <div className="rounded-card border border-hairline bg-white p-4">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          <iframe src={p.url} title={p.label || "материал"} className="aspect-[4/3] w-full rounded-card" allow="fullscreen; autoplay" />
        </div>
      );
    }
    case "video": {
      const p = block.payload as VideoPayload;
      const embed = videoEmbed(p.url);
      return (
        <div className="rounded-card border border-hairline bg-white p-5">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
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
          <a href={p.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-brand-strong underline">{p.label || "открыть видео"}</a>
        </div>
      );
    }
    case "divider":
      return <hr className="border-hairline" />;
    case "wordlist": {
      const p = block.payload as WordlistPayload;
      return (
        <div className="rounded-card border border-hairline bg-white p-4">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          <ul className="space-y-1 text-sm">
            {(p.words ?? []).map((w, i) => (
              <li key={i}><span className="font-medium">{w.word}</span> <span className="text-ink-soft">— {w.translation}</span></li>
            ))}
          </ul>
        </div>
      );
    }
    default:
      return null;
  }
}
