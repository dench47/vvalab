// Комната урока/ДЗ — структура:
// шапка: «Сменить урок» + табы «Урок | Домашнее задание» + статус ученика;
// вкладка «Урок»: секция за секцией, внизу «N из M» + Далее, справа список
// секций; вкладка «Домашнее задание»: упражнения с ответами и проверкой,
// справа карточка со всеми ДЗ ученика; плюс карточка звонка.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, ChevronDown, Phone, StickyNote, Video } from "lucide-react";
import { api } from "../../api";
import Html from "../../components/Html";
import type { LessonProgress } from "../../components/teacher/ProgressTable";
import type {
  Block,
  Lesson,
  Submission,
} from "../../types";

type AnswersData = { lesson: Lesson; blocks: Block[]; submissions: Submission[] };

const BADGE_COLORS = ["bg-brand-soft text-brand-strong", "bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700", "bg-amber-100 text-amber-700", "bg-rose-100 text-rose-700", "bg-emerald-100 text-emerald-700"];

export default function StudentHomework() {
  const { sid, lid } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState<AnswersData | null>(null);
  const [student, setStudent] = useState<{ id: number; name: string } | null>(null);
  const [hw, setHw] = useState<LessonProgress[] | null>(null);
  const [tab, setTab] = useState<"lesson" | "homework">("homework");
  const [sectionIdx, setSectionIdx] = useState(0);
  const [switcher, setSwitcher] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setData(null);
    api
      .get<AnswersData>(`/api/students/${sid}/lessons/${lid}/answers`)
      .then(setData)
      .catch((e) => setError(e.message));
    api
      .get<{ id: number; name: string }[]>("/api/students")
      .then((list) => setStudent(list.find((s) => s.id === Number(sid)) ?? null))
      .catch(() => {});
    api
      .get<LessonProgress[]>(`/api/progress/students/${sid}`)
      .then(setHw)
      .catch(() => {});
  }, [sid, lid]);

  if (data === null) {
    return <p className="text-ink-soft">{error || "Загружаем…"}</p>;
  }

  const byBlock = new Map<number, Submission[]>();
  for (const s of data.submissions) {
    byBlock.set(s.blockId, [...(byBlock.get(s.blockId) ?? []), s]);
  }
  const sections = splitSections(data.blocks);
  const current = hw?.find((r) => r.lessonId === Number(lid));
  const done = !!current && current.total > 0 && current.done >= current.total;
  const studentStatus = current
    ? current.pending > 0
      ? "На проверке"
      : done
        ? "Сдано"
        : current.done > 0
          ? "В процессе"
          : "Не сдано"
    : "";
  const letter = (student?.name ?? "?").trim().charAt(0).toUpperCase();

  return (
    <div className="space-y-4">
      {/* шапка комнаты */}
      <div className="flex flex-wrap items-center gap-2 border-b border-hairline pb-3">
        {/* сменить урок */}
        <div className="relative">
          <button
            onClick={() => setSwitcher((v) => !v)}
            className="flex items-center gap-1.5 rounded-full border border-hairline bg-white px-3.5 py-1.5 text-sm font-semibold hover:border-brand"
          >
            <ChevronDown size={15} className="rotate-90" /> Сменить урок
          </button>
          {switcher && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setSwitcher(false)} />
              <div className="absolute left-0 top-10 z-20 max-h-80 w-72 overflow-y-auto rounded-[12px] border border-hairline bg-white py-1 shadow-xl">
                {(hw ?? []).map((r) => (
                  <button
                    key={r.lessonId}
                    onClick={() => {
                      setSwitcher(false);
                      nav(`/t/students/${sid}/lessons/${r.lessonId}`);
                    }}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-brand-soft/40 ${
                      r.lessonId === Number(lid) ? "bg-brand-soft/60 font-bold" : ""
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{r.lessonTitle}</span>
                    <span className="shrink-0 text-xs text-ink-soft">
                      {r.pending > 0 ? "на проверке" : r.done >= r.total && r.total > 0 ? "сдано" : r.done > 0 ? "в процессе" : "не сдано"}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* табы */}
        <div className="flex gap-1">
          {([["lesson", "Урок"], ["homework", "Домашнее задание"]] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`border-b-2 px-3.5 py-1.5 text-sm font-bold transition ${
                tab === key ? "border-ink text-ink" : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* статус ученика + редактирование */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${
              done ? "bg-emerald-50 text-emerald-700" : "bg-page text-ink-soft"
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${done ? "bg-emerald-500" : "bg-ink-soft/50"}`} />
            {student?.name ?? "ученик"} · {studentStatus.toLowerCase()}
          </span>
          <Link
            to={`/t/lessons/${lid}`}
            className="rounded-full border border-hairline bg-white px-3.5 py-1.5 text-sm font-semibold hover:border-brand"
          >
            Редактировать
          </Link>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
    {/* центр: урок (по секциям) */}
        <div className="space-y-4">
          <h1 className="text-2xl font-bold tracking-tight">{data.lesson.title}</h1>
          {tab === "homework" ? (
            <>
              {data.blocks.map((b, i) =>
                TASK_RENDER[b.type] ? (
                  <TaskAnswerCard key={b.id} block={b} index={i} subs={byBlock.get(b.id) ?? []} />
                ) : (
                  <ContentView key={b.id} block={b} />
                ),
              )}
            </>
          ) : (
            <LessonSections
              blocks={data.blocks}
              sectionIdx={sectionIdx}
              onSection={setSectionIdx}
            />
          )}
          {data.blocks.length === 0 && (
            <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
              Урок пустой.
            </p>
          )}
        </div>

        {/* правая панель: звонок + секции (Урок) / ДЗ (проверка) + переписка */}
        <aside className="space-y-4 xl:sticky xl:top-4">
          {/* карточка звонка */}
          <div className="rounded-card border border-hairline bg-white p-4 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-page text-ink-soft">
              <Phone size={20} />
            </span>
            <p className="mt-2 text-sm font-semibold">Урок по видео</p>
            <p className="mt-1 text-xs text-ink-soft">
              Видеозвонки подключаются следующим этапом — пока занимайтесь по ссылке (Zoom) и проверяйте работы здесь.
            </p>
            <button
              disabled
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-[12px] bg-emerald-100 px-4 py-2.5 text-sm font-bold text-emerald-400/80"
              title="в разработке"
            >
              <Video size={15} /> Войти в звонок
            </button>
          </div>

          {tab === "lesson" ? (
            /* карточка «Секции» — навигация по секциям урока (скроллится) */
            <div className="rounded-card border border-hairline bg-white p-4">
              <h2 className="mb-2 font-bold">Секции</h2>
              <div className="max-h-[55vh] space-y-0.5 overflow-y-auto pr-1">
                {sections.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => setSectionIdx(i)}
                    className={`flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-sm ${
                      i === sectionIdx ? "bg-brand-soft/50 font-bold" : "hover:bg-page"
                    }`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-page text-xs font-bold text-ink-soft">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{s.title}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 space-y-1.5 border-t border-hairline pt-3">
                <button
                  onClick={() => setTab("homework")}
                  className="w-full rounded-[10px] border border-hairline px-3 py-2 text-left text-sm font-semibold hover:border-brand"
                >
                  Упражнения для ДЗ
                </button>
                <Link
                  to={`/t/lessons/${lid}`}
                  className="block w-full rounded-[10px] border border-hairline px-3 py-2 text-left text-sm font-semibold hover:border-brand"
                >
                  Дополнительно (редактор)
                </Link>
              </div>
            </div>
          ) : (
            /* карточка «Домашнее задание» — все ДЗ ученика */
            <div className="rounded-card border border-hairline bg-white p-4">
              <h2 className="mb-2 font-bold">Домашнее задание</h2>
              <div className="space-y-1">
                {(hw ?? []).map((r, i) => {
                  const isDone = r.total > 0 && r.done >= r.total;
                  const active = r.lessonId === Number(lid);
                  return (
                    <Link
                      key={r.lessonId}
                      to={`/t/students/${sid}/lessons/${r.lessonId}`}
                      className={`flex items-center gap-2.5 rounded-[10px] border px-2.5 py-2 ${
                        active ? "border-brand bg-brand-soft/40" : "border-transparent hover:bg-page"
                      }`}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-full text-sm font-extrabold ${
                          BADGE_COLORS[i % BADGE_COLORS.length]
                        }`}
                      >
                        {r.lessonTitle.trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] uppercase tracking-wide text-ink-soft/80">
                          {active ? "По текущему уроку" : "По уроку"}
                        </span>
                        <span className="block truncate text-sm font-bold">{r.lessonTitle}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          isDone ? "bg-emerald-100 text-emerald-700" : "bg-page text-ink-soft"
                        }`}
                      >
                        {isDone ? "Сдано" : r.pending > 0 ? "На проверке" : "Не сдано"}
                      </span>
                    </Link>
                  );
                })}
                {(hw ?? []).length === 0 && <p className="text-sm text-ink-soft">ДЗ пока не заданы</p>}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

// разбиение блоков урока на секции: границы — текст-блоки «— Название —»
// (в импортированных уроках секции отмечены так); без них секция одна — «Урок».
function splitSections(blocks: Block[]): { title: string; blocks: Block[] }[] {
  const out: { title: string; blocks: Block[] }[] = [];
  let cur = { title: "Урок", blocks: [] as Block[] };
  let started = false;
  for (const b of blocks) {
    const m =
      b.type === "text" &&
      typeof (b.payload as { text?: string }).text === "string" &&
      (b.payload as { text: string }).text.trim().match(/^—\s*(.+?)\s*—$/);
    if (m) {
      if (started || cur.blocks.length) out.push(cur);
      cur = { title: m[1], blocks: [] };
      started = true;
      continue;
    }
    cur.blocks.push(b);
  }
  out.push(cur);
  return out.filter(function (s) { return s.blocks.length > 0 || out.length === 1; });
}

// LessonSections — вкладка «Урок»: одна секция за раз, внизу «N из M» + Далее.
function LessonSections({
  blocks,
  sectionIdx,
  onSection,
}: {
  blocks: Block[];
  sectionIdx: number;
  onSection: (i: number) => void;
}) {
  const sections = splitSections(blocks);
  const idx = Math.min(sectionIdx, sections.length - 1);
  const sec = sections[idx];
  return (
    <div className="space-y-4">
      {sections.length > 1 && (
        <h2 className="text-lg font-bold">{sec.title}</h2>
      )}
      {sec.blocks.map((b, i) =>
        TASK_RENDER[b.type] ? (
          <TaskPlainCard key={b.id} block={b} index={i} />
        ) : (
          <ContentView key={b.id} block={b} />
        ),
      )}
      {
        <div className="sticky bottom-4 flex items-center justify-center gap-3 rounded-full border border-hairline bg-white/95 px-4 py-2.5 shadow-sm backdrop-blur">
          <button
            onClick={() => onSection(Math.max(0, idx - 1))}
            disabled={idx === 0}
            className="rounded-full px-3 py-1 text-sm font-semibold text-ink-soft hover:bg-page disabled:opacity-40"
          >
            ← Назад
          </button>
          <span className="text-sm font-bold tabular-nums">
            {idx + 1} из {sections.length}
          </span>
          <button
            onClick={() => onSection(Math.min(sections.length - 1, idx + 1))}
            disabled={idx === sections.length - 1}
            className="rounded-full bg-brand px-4 py-1.5 text-sm font-bold text-white hover:bg-brand-strong disabled:opacity-40"
          >
            Далее →
          </button>
        </div>
      }
    </div>
  );
}

const TASK_RENDER: Record<string, true> = {
  mc: true,
  gaps: true,
  matching: true,
  ordering: true,
  open: true,
  voice: true,
  build: true,
  categorize: true,
  repeat: true,
  unscramble: true,
};

// шапка карточки упражнения: только номер, без шаблонного названия типа
function TaskHead({ block, index, right }: { block: Block; index: number; right?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2.5">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-page text-sm font-bold text-ink-soft">
        {index + 1}
      </span>
      {right && <span className="ml-auto shrink-0">{right}</span>}
    </div>
  );
}

// TaskPlainCard — вкладка «Урок»: только задание, без ответов.
// TaskPlainCard — вкладка «Урок»: материал целиком (без полей ввода),
// в том виде, в каком его видит преподаватель.
function TaskPlainCard({ block, index }: { block: Block; index: number }) {
  const p = block.payload as Record<string, unknown>;
  return (
    <div className="rounded-card border border-hairline bg-white p-4">
      <TaskHead block={block} index={index} />
      <div className="space-y-2 text-sm leading-relaxed">
        {typeof p.question === "string" && p.question && <p className="font-medium">{p.question}</p>}
        {typeof p.prompt === "string" && p.prompt && <p className="font-medium">{p.prompt}</p>}
        {typeof p.hint === "string" && p.hint && <p className="text-ink-soft">Подсказка: {p.hint}</p>}

        {/* варианты теста */}
        {Array.isArray(p.options) && (
          <ul className="space-y-1.5">
            {(p.options as string[]).map((o, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-hairline text-xs font-bold text-ink-soft">
                  {i + 1}
                </span>
                <span>{o}</span>
              </li>
            ))}
          </ul>
        )}

        {/* текст с пропусками */}
        {Array.isArray(p.segments) && (
          <p className="whitespace-pre-wrap">
            {(p.segments as string[]).map((s, i) => (
              <span key={i}>
                {s}
                {i < (p.segments as string[]).length - 1 && (
                  <span className="mx-1 inline-block min-w-14 select-none border-b-2 border-ink-soft/40 text-center text-xs font-semibold text-ink-soft">
                    {Array.isArray(p.options) && (p.options as string[][])[i]?.[0]
                      ? (p.options as string[][])[i][0]
                      : "\u00A0"}
                  </span>
                )}
              </span>
            ))}
          </p>
        )}

        {/* пары соответствия */}
        {Array.isArray(p.left) && Array.isArray(p.right) && (
          <div className="grid gap-2 sm:grid-cols-2">
            <ol className="space-y-1">
              {(p.left as string[]).map((l, i) => (
                <li key={i} className="rounded-lg bg-page px-2.5 py-1.5">{l}</li>
              ))}
            </ol>
            <ol className="space-y-1">
              {(p.right as string[]).map((r, i) => (
                <li key={i} className="rounded-lg bg-page px-2.5 py-1.5">{r}</li>
              ))}
            </ol>
          </div>
        )}

        {/* наборы слов/фраз: порядок, сборка, колонки */}
        {Array.isArray(p.items) && !Array.isArray(p.segments) && (
          <ol className="space-y-1">
            {(p.items as string[]).map((it, i) => (
              <li key={i} className="rounded-lg bg-page px-2.5 py-1.5">{it}</li>
            ))}
          </ol>
        )}
        {Array.isArray(p.columns) && Array.isArray(p.items) && (
          <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${(p.columns as string[]).length}, minmax(0, 1fr))` }}>
            {(p.columns as string[]).map((c, ci) => (
              <div key={ci} className="rounded-lg border border-hairline p-2">
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-soft">{c}</p>
                <p className="text-xs text-ink-soft/70">— раскладка по колонкам —</p>
              </div>
            ))}
          </div>
        )}

        {/* текст-блок внутри задания */}
        {typeof p.text === "string" && p.text && !Array.isArray(p.segments) && (
          <p className="whitespace-pre-wrap">{p.text}</p>
        )}
        {typeof p.maxSeconds === "number" && (
          <p className="text-xs text-ink-soft">до {p.maxSeconds} сек записи</p>
        )}
      </div>
    </div>
  );
}

// TaskAnswerCard — вкладка «Домашнее задание»: задание + ответ + проверка.
function TaskAnswerCard({ block, index, subs }: { block: Block; index: number; subs: Submission[] }) {
  const [checked, setChecked] = useState(false);
  const last = subs.length ? subs[subs.length - 1] : null;
  const badge = (() => {
    if (!last) return { text: "Не решено", cls: "bg-page text-ink-soft" };
    switch (last.status) {
      case "auto_ok":
        return { text: "Верно", cls: "bg-emerald-100 text-emerald-700" };
      case "auto_fail":
        return { text: "С ошибкой", cls: "bg-red-100 text-danger" };
      case "pending":
        return { text: "На проверке", cls: "bg-amber-100 text-amber-700" };
      case "graded":
        return { text: `Проверено · ${last.score ?? "?"}`, cls: "bg-sky-100 text-sky-700" };
      default:
        return { text: last.status, cls: "bg-page text-ink-soft" };
    }
  })();

  return (
    <div className="rounded-card border border-hairline bg-white p-4">
      <TaskHead
        block={block}
        index={index}
        right={
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${badge.cls}`}>{badge.text}</span>
        }
      />
      <p className="mb-2 text-sm font-medium">{questionOf(block)}</p>
      {last ? (
        <AnswerView block={block} sub={last} />
      ) : (
        <p className="text-sm text-ink-soft">ученик ещё не отправлял ответ</p>
      )}
      {last && last.status === "pending" && (block.type === "essay" || block.type === "voice") && (
        <GradeForm sub={last} onDone={() => setChecked(true)} done={checked} />
      )}
    </div>
  );
}

function questionOf(b: Block): string {
  const p = b.payload as Record<string, unknown>;
  const q =
    (p.heading as string) ||
    (p.prompt as string) ||
    (typeof p.body === "string" ? (p.body as string) : "");
  return String(q || "").trim() || "задание";
}

// AnswerView — во что ученик ответил (кратко, по типу).
function AnswerView({ block, sub }: { block: Block; sub: Submission }) {
  const a = (sub.answer ?? {}) as Record<string, unknown>;
  if (block.type === "essay" && (typeof a.text === "string" ? a.text : "").trim()) {
    return <div className="rounded-[10px] bg-page px-3 py-2 text-sm"><Html html={String(a.text)} /></div>;
  }
  if (block.type === "voice" && sub.id > 0) {
    return (
      <div className="flex items-center gap-2">
        <audio controls src={`/api/submissions/${sub.id}/media?format=mp3`} className="w-full" />
        <a href={`/api/submissions/${sub.id}/media?format=mp3`} download={`answer-${sub.id}.mp3`} className="shrink-0 rounded-lg border border-hairline px-2.5 py-1 text-xs font-semibold text-ink-soft hover:border-brand hover:text-ink">Скачать MP3</a>
      </div>
    );
  }
  if (block.type === "test" && Array.isArray(a.correct)) {
    return (
      <p className="rounded-[10px] bg-page px-3 py-2 text-sm">
        выбрал: {(a.correct as number[]).map((i) => i + 1).join(", ")}
      </p>
    );
  }
  if (sub.id > 0) {
    return <p className="text-sm text-ink-soft">ответ отправлен — детали видны ученику</p>;
  }
  return <p className="text-sm text-ink-soft">ответ без текста</p>;
}

// GradeForm — проверка на месте: балл + комментарий.
function GradeForm({ sub, onDone, done }: { sub: Submission; onDone: () => void; done: boolean }) {
  const [score, setScore] = useState("80");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await api.post(`/api/submissions/${sub.id}/check`, { score: Number(score), comment });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-emerald-600">
        <Check size={15} /> Проверено
      </p>
    );
  }
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-hairline pt-3">
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-ink-soft">Балл (0–100)</span>
        <input
          type="number"
          min={0}
          max={100}
          value={score}
          onChange={(e) => setScore(e.target.value)}
          className="w-20 rounded-[10px] border border-hairline px-2 py-1.5 text-sm"
        />
      </label>
      <label className="min-w-40 flex-1">
        <span className="mb-1 block text-xs font-semibold text-ink-soft">Комментарий ученику</span>
        <input
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Что получилось, что подтянуть…"
          className="w-full rounded-[10px] border border-hairline px-2.5 py-1.5 text-sm focus:border-brand focus:outline-none"
        />
      </label>
      <button
        onClick={submit}
        disabled={busy}
        className="rounded-[10px] bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-strong disabled:opacity-50"
      >
        Проверено ✓
      </button>
    </div>
  );
}

function ContentView({ block }: { block: Block }) {
  switch (block.type) {
    case "note":
    case "private_note": {
      const p = block.payload as { heading?: string; body: string };
      return (
        <div className="rounded-card border border-amber-200 bg-amber-50/60 p-4">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-700">
            <StickyNote size={13} /> Заметка для вас
          </p>
          {p.heading && <p className="text-sm font-semibold">{p.heading}</p>}
          {p.body.split(/\n+/).map((par, i) => (
            <p key={i} className={i > 0 ? "mt-2 text-sm leading-relaxed" : "text-sm leading-relaxed"}>
              {par}
            </p>
          ))}
        </div>
      );
    }
    case "text":
    case "article": {
      const p = block.payload as { heading?: string; body: string };
      return (
        <div className="rounded-card border border-hairline bg-white p-5">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          <Html html={p.body} className="block leading-relaxed" />
        </div>
      );
    }
    case "image_stack":
    case "carousel": {
      const p = block.payload as { heading?: string; items: { url: string; caption: string }[] };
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
      const p = block.payload as { heading?: string; clips: { url: string; title: string }[] };
      return (
        <div className="rounded-card border border-hairline bg-white p-5">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          {(p.clips ?? []).map((c, i) => (
            <div key={i} className="mb-3">
              {c.title && <p className="mb-1 text-sm font-medium">{c.title}</p>}
              <audio controls src={c.url} className="w-full" />
            </div>
          ))}
        </div>
      );
    }
    case "link":
    case "embed": {
      const p = block.payload as { heading?: string; url: string; label?: string };
      return (
        <div className="rounded-card border border-hairline bg-white p-4">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          <iframe src={p.url} title={p.label || "материал"} className="aspect-[4/3] w-full rounded-card" allow="fullscreen" />
        </div>
      );
    }
    case "video": {
      const p = block.payload as { heading?: string; url: string; label?: string };
      return (
        <div className="rounded-card border border-hairline bg-white p-5">
          {p.heading && <p className="mb-2 font-bold">{p.heading}</p>}
          <a href={p.url} target="_blank" rel="noreferrer" className="text-brand-strong underline">{p.label || p.url}</a>
        </div>
      );
    }
    case "wordlist": {
      const p = block.payload as { heading?: string; words: { word: string; translation: string }[] };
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
