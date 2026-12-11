// Запись голоса в браузере: MediaRecorder → Blob → на сервер.
// До отправки можно перезаписать сколько угодно раз.
import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";

type State = "idle" | "recording" | "recorded" | "sending" | "sent" | "error";

function pickMime(): string | undefined {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  if (typeof MediaRecorder === "undefined") return undefined;
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

export default function VoiceRecorder({
  maxSeconds,
  onSubmit,
}: {
  maxSeconds: number;
  onSubmit: (audio: Blob) => Promise<void>;
}) {
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [url, setUrl] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  function stopTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function start() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMime();
      const rec = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stopTimer();
        stream.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        blobRef.current = blob;
        setUrl(URL.createObjectURL(blob));
        setState("recorded");
      };
      recorderRef.current = rec;
      rec.start();
      setSeconds(0);
      setState("recording");
      timerRef.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= maxSeconds) {
            // лимит — останавливаем сами
            setTimeout(() => recorderRef.current?.state === "recording" && recorderRef.current.stop(), 0);
            return maxSeconds;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setError("микрофон недоступен — разрешите доступ в браузере");
      setState("error");
    }
  }

  function reset() {
    if (url) URL.revokeObjectURL(url);
    setUrl("");
    setSeconds(0);
    blobRef.current = null;
    setState("idle");
  }

  async function send() {
    if (!blobRef.current) return;
    setState("sending");
    try {
      await onSubmit(blobRef.current);
      setState("sent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось отправить");
      setState("recorded");
    }
  }

  if (state === "sent") {
    return <p className="rounded-card bg-emerald-50 px-4 py-3 text-emerald-700">Отправлено ✓ ждём проверки учителя</p>;
  }

  const sending = state === "sending";

  return (
    <div className="space-y-3">
      {state === "idle" && (
        <button
          onClick={start}
          className="flex items-center gap-2 rounded-card bg-rose-600 px-5 py-2.5 font-medium text-white hover:bg-rose-500"
        >
          <Mic size={16} /> Начать запись
        </button>
      )}

      {state === "recording" && (
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-2 font-medium text-rose-600">
            <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-rose-600" />
            Идёт запись… {seconds}с / {maxSeconds}с
          </span>
          <button
            onClick={() => recorderRef.current?.stop()}
            className="rounded-card border border-hairline px-4 py-2 text-sm hover:border-hairline/400"
          >
            Остановить
          </button>
        </div>
      )}

      {state === "recorded" && (
        <div className="space-y-3">
          <audio controls src={url} className="w-full" />
          <div className="flex gap-2">
            <button
              onClick={send}
              disabled={sending}
              className="rounded-card bg-brand px-5 py-2 font-medium text-white hover:bg-brand-strong disabled:opacity-50"
            >
              {sending ? "Отправляем…" : "Отправить ответ"}
            </button>
            <button
              onClick={reset}
              className="rounded-card border border-hairline px-4 py-2 text-sm hover:border-hairline/400"
            >
              Перезаписать
            </button>
          </div>
        </div>
      )}

      {(state === "error" || error) && error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>
      )}
    </div>
  );
}
