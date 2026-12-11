// ИИ-ассистент преподавателя: плавающая кнопка + панель-чат справа.
// Умеет создавать курсы прямо из чата: сервер стримит шаги NDJSON-ом,
// здесь они превращаются в живой чек-лист, в конце — карточка материала
// с кнопкой «Открыть». История в localStorage.
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BookOpen, Check, History, Plus, Send, Sparkles, Square, X } from "lucide-react";
import { api } from "../../api";

// Действие из ответа ассистента (пока одно — создание курса).
type AssistAction = {
  kind: "course";
  courseId: number;
  title: string;
  modules: number;
  lessons: number;
  blocks: number;
};
type Msg = {
  role: "user" | "assistant";
  content: string;
  steps?: string[];
  action?: AssistAction;
};
type Chat = { id: string; title: string; messages: Msg[] };
type StreamEvent = {
  type: "step" | "done" | "error" | "reply";
  text?: string;
  reply?: string;
  action?: AssistAction;
};

const STORE_KEY = "valschool.assistant.chats";

const QUICK_PROMPTS = [
  "Собери материал «Еда и рестораны», уровень A2, 4 урока",
  "Составь план урока по теме Present Perfect, уровень B1",
  "Подбери 12 слов с переводом на тему «Еда в ресторане», A2",
  "Объясни разницу Past Simple / Present Perfect простыми словами",
];

function loadChats(): Chat[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Chat[]) : [];
  } catch {
    return [];
  }
}

// pl — русская плюрализация для счётчиков в карточке материала.
function pl(n: number, one: string, few: string, many: string): string {
  if (n % 100 >= 11 && n % 100 <= 14) return many;
  const d = n % 10;
  if (d === 1) return one;
  if (d >= 2 && d <= 4) return few;
  return many;
}

export default function Assistant() {
  const nav = useNavigate();
  const location = useLocation();
  const courseID = Number(location.pathname.match(/^\/t\/courses\/(\d+)/)?.[1] ?? 0);
  const [open, setOpen] = useState(false);
  const [balance, setBalance] = useState<{ isAvailable: boolean; balances: { currency: string; totalBalance: string }[] } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [chats, setChats] = useState<Chat[]>(loadChats);
  const [activeID, setActiveID] = useState<string | null>(chats[0]?.id ?? null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [liveSteps, setLiveSteps] = useState<string[]>([]);
  const [error, setError] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);

  const active = chats.find((c) => c.id === activeID) ?? null;

  function update(fn: (prev: Chat[]) => Chat[]) {
    setChats((prev) => {
      const next = fn(prev);
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next.slice(0, 20)));
      } catch {
        /* переполнение localStorage — не критично */
      }
      return next;
    });
  }

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [active?.messages.length, open, busy, liveSteps.length]);

  function appendTo(chatID: string, msg: Msg) {
    update((prev) => prev.map((c) => (c.id === chatID ? { ...c, messages: [...c.messages, msg] } : c)));
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setError("");
    const id = activeID ?? crypto.randomUUID();
    const history: Msg[] = (active?.messages ?? []).concat({ role: "user", content: q });
    if (!activeID) {
      const title = q.slice(0, 40) + (q.length > 40 ? "…" : "");
      update((prev) => [{ id, title, messages: history }, ...prev]);
      setActiveID(id);
    } else {
      update((prev) => prev.map((c) => (c.id === id ? { ...c, messages: history } : c)));
    }
    setText("");
    setBusy(true);
    setLiveSteps([]);

    const ctrl = new AbortController();
    abort.current = ctrl;
    const steps: string[] = [];
    try {
      const res = await fetch("/api/ai/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: history.map((m) => ({ role: m.role, content: m.content })),
          courseId: courseID,
        }),
        signal: ctrl.signal,
      });
      if (res.status === 401) {
        window.location.assign("/?login=1");
        throw new Error("нужен вход в кабинет");
      }
      if (!res.ok || !res.body) {
        let message = `Ошибка ${res.status}`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) message = data.error;
        } catch {
          /* ответ не JSON — останется общий текст */
        }
        throw new Error(message);
      }

      // читаем NDJSON-строки: step → чек-лист, done → итог
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let doneReply = "";
      let doneAction: AssistAction | undefined;
      let errText = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let ev: StreamEvent;
          try {
            ev = JSON.parse(line) as StreamEvent;
          } catch {
            continue;
          }
          if (ev.type === "step" && ev.text) {
            steps.push(ev.text);
            setLiveSteps([...steps]);
          } else if (ev.type === "done") {
            doneReply = ev.reply ?? "";
            doneAction = ev.action;
          } else if (ev.type === "error") {
            errText = ev.text ?? "ошибка генерации";
          }
        }
      }
      if (errText) throw new Error(errText);
      appendTo(id, { role: "assistant", content: doneReply, steps: steps.length ? steps : undefined, action: doneAction });
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") {
        appendTo(id, {
          role: "assistant",
          content: steps.length ? "Остановлено. Успел: " : "Остановлено.",
          steps: steps.length ? steps : undefined,
        });
      } else {
        setError(e instanceof Error ? e.message : "ассистент недоступен");
      }
    } finally {
      abort.current = null;
      setBusy(false);
      setLiveSteps([]);
    }
  }

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api.get<{ isAvailable: boolean; balances: { currency: string; totalBalance: string }[] }>("/api/ai/balance")
      .then((b) => { if (alive) setBalance(b); })
      .catch(() => { if (alive) setBalance(null); });
    return () => { alive = false; };
  }, [open]);

  function newChat() {
    setActiveID(null);
    setShowHistory(false);
    setText("");
    setError("");
  }

  function openCourse(a: AssistAction) {
    setOpen(false);
    nav(`/t/courses/${a.courseId}`);
  }

  return (
    <>
      {/* плавающая кнопка */}
      <button
        onClick={() => setOpen(true)}
        title="ИИ-ассистент"
        className={`fixed bottom-5 right-5 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-lg transition hover:bg-brand-strong ${
          open ? "pointer-events-none scale-90 opacity-0" : "scale-100 opacity-100"
        }`}
      >
        <Sparkles size={24} />
      </button>

      {/* панель */}
      <div
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col bg-white shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
      >
        <header className="flex items-center gap-2 border-b border-hairline px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-brand-strong">
            <Sparkles size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold leading-tight">ИИ-ассистент</p>
            <p className="text-xs text-ink-soft">методист — и создаёт материалы</p>
            {balance?.balances?.[0] && (
              <p className="text-[11px] font-semibold text-ink-soft">
                DeepSeek: {balance.balances[0].totalBalance} {balance.balances[0].currency}
                {!balance.isAvailable ? " · пополните баланс" : ""}
              </p>
            )}
          </div>
          <button
            onClick={() => setShowHistory((v) => !v)}
            title="история"
            className={`rounded-[10px] p-2 hover:bg-brand-soft/60 ${
              showHistory ? "bg-brand-soft/60 text-ink" : "text-ink-soft"
            }`}
          >
            <History size={17} />
          </button>
          <button onClick={newChat} title="новый чат" className="rounded-[10px] p-2 text-ink-soft hover:bg-brand-soft/60">
            <Plus size={17} />
          </button>
          <button
            onClick={() => setOpen(false)}
            title="закрыть"
            className="rounded-[10px] p-2 text-ink-soft hover:bg-brand-soft/60"
          >
            <X size={17} />
          </button>
        </header>

        {showHistory ? (
          <div className="flex-1 overflow-y-auto p-3">
            <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">
              История
            </p>
            {chats.length === 0 ? (
              <p className="px-1 text-sm text-ink-soft">пока пусто</p>
            ) : (
              <ul className="space-y-1">
                {chats.map((c) => (
                  <li key={c.id} className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setActiveID(c.id);
                        setShowHistory(false);
                      }}
                      className={`min-w-0 flex-1 truncate rounded-[10px] px-3 py-2 text-left text-sm font-medium hover:bg-brand-soft/40 ${
                        c.id === activeID ? "bg-brand-soft/60" : ""
                      }`}
                    >
                      {c.title}
                    </button>
                    <button
                      onClick={() => {
                        update((prev) => prev.filter((x) => x.id !== c.id));
                        if (c.id === activeID) newChat();
                      }}
                      title="удалить"
                      className="shrink-0 rounded-[10px] p-2 text-ink-soft/60 hover:bg-red-50 hover:text-danger"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="flex-1 space-y-3 overflow-y-auto bg-page p-4">
            {!active || active.messages.length === 0 ? (
              <div className="pt-6 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
                  <Sparkles size={22} />
                </span>
                <p className="mt-3 font-bold">Чем помочь с уроками?</p>
                <p className="mx-auto mt-1 max-w-xs text-sm text-ink-soft">
                  Скажите «собери материал» — и я создам курс с уроками прямо здесь.
                  Или спросите про грамматику, лексику, план урока.
                </p>
                <div className="mt-4 space-y-2 text-left">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      onClick={() => ask(q)}
                      disabled={busy}
                      className="w-full rounded-card border border-hairline bg-white px-3.5 py-2.5 text-sm font-medium hover:border-brand hover:bg-brand-soft/30 disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              active.messages.map((m, i) =>
                m.role === "user" ? (
                  <div
                    key={i}
                    className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-card bg-brand px-3.5 py-2.5 text-sm leading-relaxed text-white"
                  >
                    {m.content}
                  </div>
                ) : (
                  <div
                    key={i}
                    className="max-w-[92%] space-y-2 rounded-card border border-hairline bg-white px-3.5 py-3 text-sm leading-relaxed"
                  >
                    {m.steps && m.steps.length > 0 && <StepsList steps={m.steps} current={-1} />}
                    {m.content && <p className="whitespace-pre-wrap break-words">{m.content}</p>}
                    {m.action && (
                      <div className="rounded-[12px] border border-brand/40 bg-brand-soft/40 p-3">
                        <div className="flex items-center gap-2">
                          <BookOpen size={16} className="shrink-0 text-brand-strong" />
                          <p className="min-w-0 flex-1 truncate font-bold">{m.action.title}</p>
                        </div>
                        <p className="mt-1 text-xs text-ink-soft">
                          {m.action.modules} {pl(m.action.modules, "секция", "секции", "секций")} ·{" "}
                          {m.action.lessons} {pl(m.action.lessons, "урок", "урока", "уроков")} ·{" "}
                          {m.action.blocks} {pl(m.action.blocks, "задание", "задания", "заданий")}
                        </p>
                        <button
                          onClick={() => openCourse(m.action!)}
                          className="mt-2 w-full rounded-[10px] bg-brand px-3 py-2 text-sm font-bold text-white hover:bg-brand-strong"
                        >
                          Открыть материал
                        </button>
                      </div>
                    )}
                  </div>
                ),
              )
            )}
            {busy && liveSteps.length > 0 && (
              <div className="max-w-[92%] rounded-card border border-hairline bg-white px-3.5 py-3">
                <StepsList steps={liveSteps} current={liveSteps.length - 1} />
              </div>
            )}
            {busy && liveSteps.length === 0 && (
              <div className="flex items-center gap-1.5 px-2 text-sm text-ink-soft">
                <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
                ассистент думает…
              </div>
            )}
            {error && <p className="text-sm text-danger">{error}</p>}
            <div ref={bottom} />
          </div>
        )}

        {!showHistory && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
            className="flex items-end gap-2 border-t border-hairline p-3"
          >
            <textarea
              rows={1}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e: KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  (e.currentTarget.form as HTMLFormElement)?.requestSubmit();
                }
              }}
              placeholder="Спросите или попросите собрать материал…"
              className="min-h-11 max-h-36 flex-1 resize-none rounded-card border border-hairline px-3 py-2.5 text-sm focus:border-brand focus:outline-none"
            />
            {busy ? (
              <button
                type="button"
                onClick={() => abort.current?.abort()}
                title="остановить"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-600"
              >
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                disabled={!text.trim()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-strong disabled:opacity-50"
              >
                <Send size={17} />
              </button>
            )}
          </form>
        )}
      </div>
    </>
  );
}

// StepsList — чек-лист шагов генерации: зелёные галочки по пройденным,
// спиннер на текущем (current = -1 — всё выполнено).
function StepsList({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((s, i) => (
        <li key={i} className="flex items-start gap-2 text-sm">
          {i < current || current === -1 ? (
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
              <Check size={11} strokeWidth={3} />
            </span>
          ) : i === current ? (
            <span className="mt-0.5 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand-strong border-t-transparent" />
          ) : (
            <span className="mt-0.5 h-4 w-4 shrink-0 rounded-full bg-page" />
          )}
          <span className={i === current ? "font-medium text-ink" : "text-ink-soft"}>{s}</span>
        </li>
      ))}
    </ol>
  );
}
