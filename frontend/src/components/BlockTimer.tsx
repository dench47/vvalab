// Таймер на упражнение: серверный старт у ученика + обратный отсчёт.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";

export function useBlockTimers(token?: string, classId?: string | number) {
  const [starts, setStarts] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!token || !classId) return;
    api.get<{ blockId: number; startedAt: string }[]>(`/api/s/${token}/classes/${classId}/block-timers`)
      .then((list) => setStarts(Object.fromEntries(list.map((x) => [x.blockId, x.startedAt]))))
      .catch(() => {});
  }, [token, classId]);
  const start = useCallback(async (blockId: number) => {
    if (!token || !classId) return;
    const res = await api.post<{ startedAt: string }>(`/api/s/${token}/classes/${classId}/blocks/${blockId}/start-timer`);
    setStarts((prev) => ({ ...prev, [blockId]: res.startedAt }));
  }, [token, classId]);
  return { starts, start };
}

function beep(src: string) {
  try { void new Audio(src).play().catch(() => {}); } catch { /* звук не критичен */ }
}

export function BlockTimerGate({ seconds, startedAt, onStart, children }: { seconds: number; startedAt?: string; onStart: () => void; children: React.ReactNode }) {
  const [now, setNow] = useState(Date.now());
  const startedSound = useRef(false);
  const endedSound = useRef(false);
  useEffect(() => {
    if (!startedAt) return;
    if (!startedSound.current) { startedSound.current = true; beep("/sounds/notification1.mp3"); }
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [startedAt]);
  const leftNow = startedAt ? Math.max(0, Math.ceil((new Date(startedAt).getTime() + seconds * 1000 - now) / 1000)) : -1;
  useEffect(() => {
    if (startedAt && leftNow === 0 && !endedSound.current) { endedSound.current = true; beep("/sounds/notification3.mp3"); }
  }, [leftNow, startedAt]);
  // без лимита упражнение никогда не превращается в таймер
  if (seconds <= 0) return <>{children}</>;
  if (!startedAt) {
    return (
      <div className="rounded-card border border-sky-200 bg-sky-50/60 p-6 text-center">
        <p className="text-3xl">⏱</p>
        <p className="mt-2 font-bold">Упражнение на время</p>
        <p className="mt-1 text-sm text-ink-soft">На выполнение — {Math.round(seconds / 60)} мин. Нажмите «Начать», чтобы открыть задание.</p>
        <button onClick={onStart} className="mt-4 rounded-card bg-brand px-6 py-2.5 font-semibold text-white hover:bg-brand-strong">
          Начать
        </button>
      </div>
    );
  }
  const left = Math.max(0, Math.ceil((new Date(startedAt).getTime() + seconds * 1000 - now) / 1000));
  return (
    <div className="relative">
      <div className={`absolute -top-3 right-2 z-20 rounded-full px-3 py-1 text-xs font-bold shadow ${left > 0 ? "bg-ink text-white" : "bg-red-600 text-white"}`}>
        ⏱ {left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "время вышло"}
      </div>
      <div className={left > 0 ? "" : "pointer-events-none opacity-50"}>{children}</div>
    </div>
  );
}
