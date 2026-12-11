// Карточка ответа на проверке: задание, ответ/голос/фото, балл и комментарий.
import { useState } from "react";
import { Image as ImageIcon, MessageSquare, Mic } from "lucide-react";
import { api } from "../../api";
import Html from "../../components/Html";
type EssayLike = { heading?: string; prompt?: string; body?: string };

export type ReviewItem = {
  id: number;
  studentName: string;
  lessonTitle: string;
  courseTitle: string;
  blockType: string;
  blockPayload: unknown;
  answer: { text?: string };
  createdAt: string;
  mediaKind?: "audio" | "image"; // вложение ученика: голос или фото работы
};

export default function ReviewCard({
  item,
  onDone,
}: {
  item: ReviewItem;
  onDone: (id: number) => void;
}) {
  const [score, setScore] = useState("80");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/submissions/${item.id}/check`, {
        score: Number(score),
        comment,
      });
      onDone(item.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  const isVoice = item.blockType === "voice";
  const payload = (item.blockPayload ?? {}) as EssayLike;
  const inputCls =
    "w-full rounded-[10px] border border-hairline bg-white px-3 py-2 focus:border-brand focus:outline-none";

  return (
    <div className="rounded-card border border-hairline bg-white p-5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="font-bold">{item.studentName}</span>
          <span className="text-ink-soft">
            {" "}
            · {item.courseTitle} / {item.lessonTitle}
          </span>
        </div>
        <span className="text-xs text-ink-soft">
          {new Date(item.createdAt).toLocaleString("ru-RU")}
        </span>
      </div>

      <div className="mb-3 rounded-[10px] bg-page p-3 text-sm">
        <p className="flex items-center gap-1.5 font-semibold">{isVoice ? <Mic size={14} /> : <MessageSquare size={14} />}Задание</p>
        <p className="mt-1 text-ink-soft">
          {payload.prompt || payload.heading || payload.body || "задание"}
        </p>
      </div>

      {item.mediaKind === "image" ? (
        <div className="mb-3 rounded-[10px] border border-hairline p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            <ImageIcon size={13} /> Работа ученика
          </p>
          <a href={`/api/submissions/${item.id}/media`} target="_blank" rel="noreferrer" title="открыть в новой вкладке">
            <img
              src={`/api/submissions/${item.id}/media`}
              alt="работа ученика"
              className="max-h-[420px] w-auto rounded-[8px] hover:opacity-90"
            />
          </a>
          {item.answer?.text?.trim() && (
            <div className="mt-2 text-sm"><Html html={item.answer.text} /></div>
          )}
        </div>
      ) : item.mediaKind === "audio" ? (
        <div className="mb-3 flex items-center justify-between gap-2">
          <audio controls src={`/api/submissions/${item.id}/media?format=mp3`} className="w-full" />
          <a href={`/api/submissions/${item.id}/media?format=mp3`} download={`answer-${item.id}.mp3`} className="shrink-0 rounded-lg border border-hairline px-2.5 py-1 text-xs font-semibold text-ink-soft hover:border-brand hover:text-ink">Скачать MP3</a>
        </div>
      ) : (
        <div className="mb-3 rounded-[10px] border border-hairline p-3">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">
            Ответ ученика
          </p>
          <div className="text-sm"><Html html={item.answer?.text ?? "—"} /></div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">Балл (0–100)</span>
          <input
            type="number"
            min={0}
            max={100}
            value={score}
            onChange={(e) => setScore(e.target.value)}
            className="w-24 rounded-[10px] border border-hairline px-3 py-2"
          />
        </label>
        <label className="min-w-0 flex-1 sm:min-w-64">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">
            Комментарий ученику
          </span>
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Что получилось, что подтянуть…"
            className={inputCls}
          />
        </label>
        <button
          onClick={submit}
          disabled={busy}
          className="rounded-[10px] bg-brand px-4 py-2.5 font-bold text-white hover:bg-brand-strong disabled:opacity-50"
        >
          {busy ? "Сохраняем…" : "Проверено ✓"}
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
