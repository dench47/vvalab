// Визуальный выбор шаблона упражнения: плитки с превью.
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { CATALOG, type CatalogItem } from "./catalog";
import { PICKER_GROUPS, TEMPLATE_DESCRIPTIONS, templatePreview } from "./templatePreviews";

function Tile({ item, selected, onPick }: { item: CatalogItem; selected: boolean; onPick: (item: CatalogItem) => void }) {
  const Icon = item.icon;
  const preview = templatePreview(item.id);
  return (
    <button
      type="button"
      onClick={() => onPick(item)}
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition ${
        selected
          ? "border-brand ring-2 ring-brand/20"
          : "border-hairline hover:-translate-y-0.5 hover:border-brand hover:shadow-md"
      }`}
      aria-pressed={selected}
    >
      <span className="relative block aspect-[496/256] w-full overflow-hidden bg-page">
        {preview ? (
          <img src={preview} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-brand-strong/50">
            <Icon size={28} />
          </span>
        )}
        {selected && (
          <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-brand px-2 py-1 text-[11px] font-bold text-white shadow">
            <Check size={12} /> выбран
          </span>
        )}
      </span>
      <span className="flex flex-1 flex-col px-3 py-2.5">
        <span className="text-sm font-bold leading-snug">{item.title}</span>
        <span className="mt-0.5 text-[11px] leading-snug text-ink-soft">
          {TEMPLATE_DESCRIPTIONS[item.id] || ""}
        </span>
      </span>
    </button>
  );
}

export function TemplatePicker({
  value,
  onPick,
}: {
  value?: string;
  onPick: (item: CatalogItem) => void;
}) {
  return (
    <div className="space-y-6">
      {PICKER_GROUPS.map((group) => {
        const items = group.ids
          .map((id) => CATALOG.find((it) => it.id === id))
          .filter((it): it is CatalogItem => !!it);
        if (!items.length) return null;
        return (
          <section key={group.title}>
            <div className="mb-2.5 flex items-center gap-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-ink-soft">{group.title}</h2>
              <span className="h-px flex-1 bg-hairline" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => (
                <Tile key={item.id} item={item} selected={value === item.id} onPick={onPick} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function TemplatePickerDialog({
  open,
  value,
  onPick,
  onClose,
}: {
  open: boolean;
  value?: string;
  onPick: (item: CatalogItem) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-ink/35 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Выбор шаблона"
    >
      <div
        className="my-3 w-full max-w-6xl rounded-2xl bg-page shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 rounded-t-2xl border-b border-hairline bg-page px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Выбор шаблона</h2>
            <p className="text-xs text-ink-soft">Нажмите на картинку — содержимое заменится пустым шаблоном.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-hairline bg-white p-2 hover:border-brand"
            aria-label="Закрыть"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-4 sm:p-5">
          <TemplatePicker value={value} onPick={(item) => { onPick(item); onClose(); }} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
