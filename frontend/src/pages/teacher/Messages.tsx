// Сообщения — отдельный экран учителя: список учеников + тред справа.
// Живое обновление через SSE: новые реплики прилетают без перезагрузки.
import { FormEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, MessageCircle, Send } from "lucide-react";
import { api } from "../../api";
import { subscribeTeacher } from "../../events";
import type { Message, Student } from "../../types";

type Thread = { student: Student; last?: Message; unread: number };

export default function Messages() {
  const [params, setParams] = useSearchParams();
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const selected = Number(params.get("student")) || 0;
  const [tick, setTick] = useState(0); // обновить тред по событию

  function load() {
    Promise.all([
      api.get<Student[]>("/api/students"),
      api.get<{ threads: { studentId: number; unread: number; last?: Message }[] }>(
        "/api/messages/threads",
      ),
    ])
      .then(([students, info]) => {
        const byStudent = new Map(info.threads.map((t) => [t.studentId, t]));
        const list: Thread[] = students.map((s) => ({
          student: s,
          unread: byStudent.get(s.id)?.unread ?? 0,
          last: byStudent.get(s.id)?.last,
        }));
        list.sort((a, b) => {
          const at = a.last ? Date.parse(a.last.createdAt) : 0;
          const bt = b.last ? Date.parse(b.last.createdAt) : 0;
          return bt - at;
        });
        setThreads(list);
      })
      .catch(() => setThreads([]));
  }

  useEffect(load, [tick]);

  // SSE: новое сообщение от ученика → обновить список (и тред, если открыт)
  useEffect(
    () =>
      subscribeTeacher(() => {
        load();
        setTick((t) => t + 1);
      }),
    [],
  );

  const active = threads?.find((t) => t.student.id === selected);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Сообщения</h1>
        <p className="mt-1 text-ink-soft">Переписка с учениками — новые сообщения прилетают мгновенно.</p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        {/* список тредов */}
        <aside
          className={`rounded-card border border-hairline bg-white ${
            selected ? "hidden lg:block" : "block"
          }`}
        >
          {threads === null ? (
            <p className="p-4 text-sm text-ink-soft">Загружаем…</p>
          ) : threads.length === 0 ? (
            <div className="p-6 text-center">
              <MessageCircle size={28} className="mx-auto text-ink-soft/50" />
              <p className="mt-2 text-sm text-ink-soft">Учеников пока нет</p>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-hairline/60 overflow-y-auto">
              {threads.map((t) => (
                <li key={t.student.id}>
                  <button
                    onClick={() => setParams({ student: String(t.student.id) }, { replace: true })}
                    className={`flex w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-brand-soft/30 ${
                      t.student.id === selected ? "bg-brand-soft/50" : ""
                    }`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-strong">
                      {t.student.name.trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{t.student.name}</span>
                      <span className="block truncate text-xs text-ink-soft">
                        {t.last
                          ? (t.last.sender === "teacher" ? "Вы: " : "") + t.last.text
                          : "нет сообщений"}
                      </span>
                    </span>
                    {t.unread > 0 && (
                      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white">
                        {t.unread}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* тред */}
        <section className="flex min-h-[60vh] flex-col rounded-card border border-hairline bg-white">
          {active ? (
            <>
              <div className="flex items-center gap-3 border-b border-hairline px-4 py-3">
                <button
                  onClick={() => setParams({}, { replace: true })}
                  className="rounded-[10px] p-1.5 text-ink-soft hover:bg-brand-soft/60 lg:hidden"
                  title="к списку"
                >
                  <ArrowLeft size={18} />
                </button>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-strong">
                  {active.student.name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate font-bold">{active.student.name}</span>
              </div>
              <Thread
                studentID={active.student.id}
                tick={tick}
                onRead={() => {
                  // диалог прочитан: убираем кружок в списке и бейдж в меню
                  setTick((t) => t + 1);
                  window.dispatchEvent(new Event("valschool:counters"));
                }}
              />
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <MessageCircle size={36} className="text-ink-soft/40" />
              <p className="mt-3 font-semibold">Выберите ученика</p>
              <p className="mt-1 max-w-xs text-sm text-ink-soft">
                Слева — ваши переписки. Новые сообщения прилетают мгновенно.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Thread({
  studentID,
  tick,
  onRead,
}: {
  studentID: number;
  tick: number;
  onRead?: () => void;
}) {
  const [list, setList] = useState<Message[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  function load() {
    api
      .get<Message[]>(`/api/students/${studentID}/messages`)
      .then((msgs) => {
        setList(msgs);
        onRead?.();
      })
      .catch(() => {});
  }

  useEffect(load, [studentID, tick]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [list?.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    try {
      await api.post(`/api/students/${studentID}/messages`, { text: t });
      setText("");
      load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {(list ?? []).length === 0 && (
          <p className="py-8 text-center text-sm text-ink-soft">
            Напишите первым — сообщение появится у ученика мгновенно.
          </p>
        )}
        {(list ?? []).map((m) => (
          <div
            key={m.id}
            className={`max-w-[85%] rounded-card px-3.5 py-2 sm:max-w-[70%] ${
              m.sender === "teacher" ? "ml-auto bg-brand text-white" : "border border-hairline bg-page"
            }`}
          >
            <p className="min-w-0 whitespace-pre-wrap break-words">{m.text}</p>
            <p
              className={`mt-1 text-right text-[11px] ${
                m.sender === "teacher" ? "text-white/70" : "text-ink-soft/60"
              }`}
            >
              {new Date(m.createdAt).toLocaleString("ru-RU", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-hairline p-3">
        <textarea
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement)?.requestSubmit();
            }
          }}
          placeholder="Сообщение ученику…"
          className="min-h-10 flex-1 resize-none rounded-[10px] border border-hairline px-3 py-2 text-sm focus:border-brand focus:outline-none"
        />
        <button
          disabled={busy || !text.trim()}
          className="flex shrink-0 items-center rounded-[10px] bg-brand px-3.5 text-white hover:bg-brand-strong disabled:opacity-50"
        >
          <Send size={16} />
        </button>
      </form>
    </>
  );
}
