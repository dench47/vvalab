// Полноэкранная форма создания блока по шаблону: редактор + сохранение.
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import BlockBody, { type Draft } from "./editors";
import { defaultBlock } from "./payloads";
import type { CatalogItem } from "./catalog";
import type { BlockType } from "../../types";

export type MakerDraft = { type: BlockType; payload: unknown; answer: unknown; maxAttempts: number };

export default function TemplateForm({
  item,
  busy,
  onDone,
  onCancel,
}: {
  item: CatalogItem;
  busy: boolean;
  onDone: (draft: MakerDraft) => void;
  onCancel: () => void;
}) {
  const initial = defaultBlock(item.blockType, item.variant);
  const [draft, setDraft] = useState<Draft>({ payload: initial.payload, answer: initial.answer });
  const [attempts, setAttempts] = useState(1);
  const [error, setError] = useState("");

  function save() {
    setError("");
    if (!item.blockType) {
      setError("шаблон не подключён");
      return;
    }
    onDone({ type: item.blockType, payload: draft.payload, answer: draft.answer, maxAttempts: attempts });
  }

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-page">
      <div className="mx-auto max-w-3xl px-4 py-5">
        <div className="mb-4 flex items-center gap-3">
          <button
            onClick={onCancel}
            className="flex items-center gap-1.5 rounded-full border border-hairline bg-white px-3.5 py-2 text-sm font-semibold hover:border-brand"
          >
            <ArrowLeft size={15} /> Отмена
          </button>
          <h1 className="text-xl font-bold tracking-tight">{item.title}</h1>
        </div>

        <div className="rounded-card border border-hairline bg-white p-4">
          <BlockBody type={item.blockType} draft={draft} setDraft={setDraft} />
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            попыток:
            <input
              type="number"
              min={0}
              max={20}
              value={attempts}
              onChange={(e) => setAttempts(Number(e.target.value))}
              className="w-20 rounded-lg border border-hairline px-2 py-1"
            />
            <span className="text-xs">0 — без ограничений</span>
          </label>
          <button
            onClick={save}
            disabled={busy}
            className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            {busy ? "Сохраняем…" : "Сохранить"}
          </button>
        </div>
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      </div>
    </div>
  );
}
