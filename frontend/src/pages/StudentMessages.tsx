// Переписка с преподавателем в кабинете ученика.
import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Link2, Send } from "lucide-react";
import { api } from "../api";
import { subscribeStudent } from "../events";
import type { Message } from "../types";

export default function StudentMessages() {
  const { token } = useParams();
  const [list, setList] = useState<Message[] | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  function load() {
    return api
      .get<Message[]>(`/api/s/${token}/messages`)
      .then((msgs) => {
        setList(msgs);
        // переписка открыта — бейдж непрочитанных в шапке гасим
        window.dispatchEvent(new Event("valschool:counters"));
      })
      .catch((e) => setError(e.message));
  }

  useEffect(() => {
    load();
    // реплики преподавателя прилетают мгновенно
    return subscribeStudent(token!, () => load());
  }, [token]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [list?.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    try {
      await api.post(`/api/s/${token}/messages`, { text: t });
      setText("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "не удалось отправить");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-56px)] w-full max-w-3xl flex-1 flex-col px-4 py-6">
      <h1 className="mb-4 text-2xl font-bold tracking-tight">Сообщения</h1>
        {error && list === null ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <Link2 className="text-ink-soft" size={36} />
            <p className="mt-3 text-ink-soft">{error}</p>
          </div>
        ) : (
          <div className="flex flex-1 flex-col justify-end space-y-2 pb-4">
            {(list ?? []).length === 0 && (
              <p className="py-10 text-center text-sm text-ink-soft">
                Здесь можно написать преподавателю: спросить, отправить работу или договориться
                об уроке.
              </p>
            )}
            {(list ?? []).map((m) => (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-card px-4 py-2.5 sm:max-w-[70%] ${
                  m.sender === "student"
                    ? "self-end bg-brand text-white"
                    : "self-start border border-hairline bg-white"
                }`}
              >
                <p className="min-w-0 whitespace-pre-wrap break-words">{m.text}</p>
                <p
                  className={`mt-1 text-right text-[11px] ${
                    m.sender === "student" ? "text-white/70" : "text-ink-soft/60"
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
        )}

        <form
          onSubmit={send}
          className="sticky bottom-0 -mx-4 flex gap-2 border-t border-hairline bg-page/95 px-4 py-3 backdrop-blur"
        >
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
            placeholder="Сообщение преподавателю…"
            className="min-h-11 flex-1 resize-none rounded-card border border-hairline bg-white px-3 py-2.5 focus:border-brand focus:outline-none"
          />
          <button
            disabled={busy || !text.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-card bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            <Send size={16} />
          </button>
        </form>
      </main>
  );
}
