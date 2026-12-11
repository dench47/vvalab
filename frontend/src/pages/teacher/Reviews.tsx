// Проверка: ручные ответы и присланные домашние задания.
import { useEffect, useState } from "react";
import { ArrowRight, ClipboardCheck, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api";
import ReviewCard, { type ReviewItem } from "./ReviewCard";

type PendingHomework = {
  id: number;
  classId: number;
  className: string;
  studentId: number;
  studentName: string;
  lessonId: number;
  lessonTitle: string;
  submittedAt: string | null;
};

export default function Reviews() {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [homework, setHomework] = useState<PendingHomework[] | null>(null);
  const [hwOpen, setHwOpen] = useState(false);
  const [error, setError] = useState("");
  const nav = useNavigate();

  useEffect(() => {
    api
      .get<ReviewItem[]>("/api/reviews")
      .then(setItems)
      .catch((e) => setError(e.message));
    api
      .get<PendingHomework[]>("/api/reviews/homework")
      .then(setHomework)
      .catch(() => setHomework([]));
  }, []);

  const hw = homework ?? [];
  const classCount = new Set(hw.map((h) => h.classId)).size;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Проверка</h1>
        <p className="mt-1 text-ink-soft">
          Письменные и голосовые ответы учеников, а также присланные домашние задания.
        </p>
      </header>

      {hw.length > 0 && (
        <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-[#fff8e6] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-400 text-lg font-bold text-white">!</span>
            <div>
              <p className="font-bold text-ink">Есть непроверенные домашние задания</p>
              <p className="mt-0.5 text-sm text-ink-soft">
                {hw.length} работ от учеников · {classCount} {classCount === 1 ? "класс" : "классов"}
              </p>
            </div>
          </div>
          <button
            onClick={() => setHwOpen(true)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-500"
          >
            Подробнее <ArrowRight size={16} />
          </button>
        </div>
      )}

      {items === null ? (
        <p className="text-ink-soft">{error || "Загружаем…"}</p>
      ) : items.length > 0 ? (
        <div className="space-y-4">
          {items.map((item) => (
            <ReviewCard
              key={item.id}
              item={item}
              onDone={(id) => setItems(items.filter((x) => x.id !== id))}
            />
          ))}
        </div>
      ) : hw.length === 0 ? (
        <div className="rounded-card border border-dashed border-hairline bg-white p-10 text-center">
          <ClipboardCheck size={36} className="mx-auto text-ink-soft/50" />
          <p className="mt-3 font-semibold">Очередь пуста — всё проверено</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
            Сюда попадают только те задания, которые проверяются вручную: эссе, голосовые ответы и «послушай и повтори».
            Домашние задания появятся здесь, как только ученики пришлют их на проверку.
          </p>
        </div>
      ) : (
        <div className="rounded-card border border-hairline bg-white p-6 text-sm text-ink-soft">
          Письменных ответов на ручную проверку нет. Присланные домашние задания — в блоке выше.
        </div>
      )}

      {hwOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 py-10" onClick={() => setHwOpen(false)}>
          <div className="w-full max-w-3xl rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-2xl font-bold">Домашние работы на проверку</h2>
              <button onClick={() => setHwOpen(false)} className="rounded p-1 text-ink-soft hover:bg-page">
                <X size={22} />
              </button>
            </div>
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-[#e8f8fe] px-3 py-2.5 text-sm text-[#1d9cc9]">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-[#7fd2ee] text-xs font-bold">i</span>
              Это классы, в которых есть непроверенные домашние работы
            </div>
            <p className="mb-2 text-sm text-ink-soft">Количество классов {classCount}</p>
            <div className="divide-y divide-hairline">
              {hw.map((h) => (
                <div key={h.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-rose-100 text-lg font-bold text-rose-500">
                    {h.studentName.trim().charAt(0).toUpperCase() || "У"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{h.studentName}</p>
                    <p className="text-xs text-ink-soft">{h.className} · {h.lessonTitle}</p>
                  </div>
                  <button
                    onClick={() => { setHwOpen(false); nav(`/t/classes/${h.classId}/homework/${h.id}`); }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#37b6e8] px-4 py-2 text-sm font-bold text-white hover:bg-[#2aa5d6]"
                  >
                    <ArrowRight size={15} /> Войти в класс
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
