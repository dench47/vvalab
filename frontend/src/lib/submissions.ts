// Идемпотентное слияние WS-кадра ответа в список сабмиссий комнаты:
// по (blockId, studentId, attempt) — дубль кадра не размножает ответы.
import type { Submission, SubmissionStatus } from "../types";

export type SubmissionPatch = {
  blockId: number;
  studentId: number;
  attempt: number;
  status: string;
  answer: unknown;
  fieldResults?: boolean[] | null;
  focusField?: number | null;
  isTeacher?: boolean;
};

// Порядок как на сервере: по номеру попытки, при равенстве — по id.
// Комната везде берёт «последнюю» попытку как .at(-1), поэтому список после
// слияния обязан быть отсортирован, иначе ответ и точки показывают устаревшее.
function sortByAttempt(list: Submission[]): Submission[] {
  return [...list].sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0) || a.id - b.id);
}

export function mergeSubmission(list: Submission[], inc: SubmissionPatch): Submission[] {
  const fieldResults = Array.isArray(inc.fieldResults) ? inc.fieldResults : undefined;
  const idx = list.findIndex(
    (s) => s.blockId === inc.blockId && s.studentId === inc.studentId && s.attempt === inc.attempt,
  );
  if (idx >= 0) {
    const next = [...list];
    next[idx] = { ...next[idx], status: inc.status as SubmissionStatus, answer: inc.answer, fieldResults, isTeacher: inc.isTeacher, focusField: inc.focusField ?? null };
    return sortByAttempt(next);
  }
  return sortByAttempt([
    ...list,
    {
      id: -Date.now(),
      studentId: inc.studentId,
      lessonId: 0,
      blockId: inc.blockId,
      attempt: inc.attempt,
      isTeacher: inc.isTeacher,
      answer: inc.answer,
      fieldResults,
      focusField: inc.focusField ?? null,
      status: inc.status as SubmissionStatus,
      score: null,
      teacherComment: null,
      createdAt: new Date().toISOString(),
      checkedAt: null,
    },
  ]);
}

// Сброс ответов по блоку: без studentId — у всех учеников (сервер стирает весь блок).
export function dropSubmissions(list: Submission[], blockId: number, studentId?: number): Submission[] {
  return list.filter((s) => !(s.blockId === blockId && (studentId === undefined || s.studentId === studentId)));
}
