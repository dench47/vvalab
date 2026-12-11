// Периодическая сверка комнаты с сервером: WS-кадры могут теряться (переподключение,
// вкладка в фоне), из-за чего у ролей расходились точки и значения. Опрос раз в
// N секунд добавляет то, чего нет локально, и не откатывает свежие WS-записи.
import type { ClassRoomData, Submission } from "../types";

const key = (s: Submission) => `${s.blockId}:${s.studentId}:${s.attempt}`;

export function mergeRoomData(prev: ClassRoomData | null, next: ClassRoomData): ClassRoomData {
  if (!prev) return next;
  const byKey = new Map<string, Submission>();
  for (const s of next.submissions) byKey.set(key(s), s);
  const now = Date.now();
  for (const s of prev.submissions) {
    const k = key(s);
    if (byKey.has(k)) continue;
    // Локальные записи из WS (отрицательный id) держим недолго: после ответа
    // сервера они придут с настоящим id, а после сброса не должны висеть вечно.
    const age = now + s.id;
    if (s.id < 0 && age < 15000) byKey.set(k, s);
  }
  const submissions = [...byKey.values()].sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0) || a.id - b.id);
  return { ...next, resetAt: prev.resetAt, submissions };
}
