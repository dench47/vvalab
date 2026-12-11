// Таблица прогресса: строка = ученик (для урока) или урок (для ученика).
// Кнопка «Сбросить» — дать пересдачу (удалить ответы ученика по уроку).
import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { api } from "../../api";

export type LessonProgress = {
  studentId: number;
  studentName: string;
  lessonId: number;
  lessonTitle: string;
  moduleTitle: string;
  courseTitle: string;
  total: number;
  done: number;
  ok: number;
  pending: number;
  isHomework?: boolean; // назначен точечно как ДЗ
  assignedAt?: string; // когда задано (для ДЗ)
};

export function ProgressByLesson({ lessonID }: { lessonID: number }) {
  const [rows, setRows] = useState<LessonProgress[] | null>(null);
  useEffect(() => {
    api.get<LessonProgress[]>(`/api/progress/lessons/${lessonID}`).then(setRows).catch(() => {});
  }, [lessonID]);
  return (
    <ProgressBlock
      rows={rows}
      rowLabel={(p) => p.studentName}
      onReset={(p) => reset(p.studentId, p.lessonId, rows, setRows)}
    />
  );
}

export function ProgressByStudent({ studentID }: { studentID: number }) {
  const [rows, setRows] = useState<LessonProgress[] | null>(null);
  useEffect(() => {
    api.get<LessonProgress[]>(`/api/progress/students/${studentID}`).then(setRows).catch(() => {});
  }, [studentID]);
  return (
    <ProgressBlock
      rows={rows}
      rowLabel={(p) => `${p.courseTitle} / ${p.lessonTitle}`}
      onReset={(p) => reset(studentID, p.lessonId, rows, setRows)}
    />
  );
}

async function reset(
  studentID: number,
  lessonID: number,
  rows: LessonProgress[] | null,
  setRows: (r: LessonProgress[] | null) => void,
) {
  if (
    !window.confirm(
      "Сбросить ответы ученика по этому уроку? Урок можно будет пройти заново, прежние ответы исчезнут.",
    )
  ) {
    return;
  }
  await api.del(`/api/students/${studentID}/answers/${lessonID}`);
  setRows(
    (rows ?? []).map((r) =>
      r.lessonId === lessonID ? { ...r, done: 0, ok: 0, pending: 0 } : r,
    ),
  );
}

function ProgressBlock({
  rows,
  rowLabel,
  onReset,
}: {
  rows: LessonProgress[] | null;
  rowLabel: (p: LessonProgress) => string;
  onReset?: (p: LessonProgress) => void;
}) {
  if (rows === null) return <p className="text-sm text-ink-soft">Загружаем…</p>;
  if (rows.length === 0) {
    return <p className="text-sm text-ink-soft">пока нет данных — выдайте курс или назначьте урок</p>;
  }
  return (
    <div className="overflow-x-auto rounded-card border border-hairline">
      <table className="w-full text-left text-sm">
        <thead className="bg-page text-ink-soft">
          <tr>
            <th className="px-3 py-2" />
            <th className="px-3 py-2 font-medium">Выполнено</th>
            <th className="px-3 py-2 font-medium">Верно</th>
            <th className="px-3 py-2 font-medium">Прогресс</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            <tr key={i} className="border-t border-hairline/60">
              <td className="px-3 py-2 font-medium">{rowLabel(p)}</td>
              <td className="px-3 py-2">
                {p.done}/{p.total}
              </td>
              <td className="px-3 py-2">{p.ok > 0 ? `✅ ${p.ok}` : "—"}</td>
              <td className="px-3 py-2">
                {p.total > 0 ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2 w-16 overflow-hidden rounded-full bg-brand-soft/60 sm:w-24">
                      <span
                        className="block h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.round((p.done / p.total) * 100)}%` }}
                      />
                    </span>
                    {p.pending > 0 && (
                      <span className="rounded-full bg-amber-100 px-2 text-xs text-amber-700">
                        {p.pending} на проверке
                      </span>
                    )}
                    {p.done > 0 && onReset && (
                      <button
                        onClick={() => onReset(p)}
                        title="сбросить ответы (пересдача)"
                        className="rounded-[8px] p-1 text-ink-soft/70 hover:bg-brand-soft/60 hover:text-ink"
                      >
                        <RotateCcw size={14} />
                      </button>
                    )}
                  </span>
                ) : (
                  "нет заданий"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
