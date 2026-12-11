import { RotateCcw } from "lucide-react";

export default function ConfirmReset({
  open,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/30 px-4" onClick={onCancel}>
      <div
        className="w-full max-w-md rounded-[18px] border border-hairline bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-strong">
            <RotateCcw size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-ink">Сбросить ответы?</h2>
            <p className="mt-1 text-sm leading-6 text-ink-soft">
              Ответы учеников по этому упражнению будут удалены. Упражнение можно пройти заново.
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={busy}
            className="rounded-full border border-hairline bg-white px-4 py-2 text-sm font-semibold text-ink-soft hover:border-brand disabled:opacity-50"
          >
            Отмена
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            {busy ? "Сбрасываем…" : "Сбросить"}
          </button>
        </div>
      </div>
    </div>
  );
}
