// Текст с иконкой карандаша: клик — переименовать (Enter/потеря фокуса — сохранить, Esc — отмена).
import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";

export default function InlineEdit({
  value,
  onSave,
  hidePencil = false,
}: {
  value: string;
  onSave: (v: string) => void | Promise<void>;
  // hidePencil — без карандаша (как в витрине материала): правим двойным кликом
  hidePencil?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const active = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  async function commit() {
    if (!active.current) return;
    active.current = false;
    setEditing(false);
    const v = draft.trim();
    if (v && v !== value) {
      await onSave(v);
    } else {
      setDraft(value);
    }
  }

  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") commit();
    if (e.key === "Escape") {
      active.current = false;
      setDraft(value);
      setEditing(false);
    }
  }

  if (!editing) {
    if (hidePencil) {
      return (
        <span
          className="min-w-0 truncate font-medium"
          title="двойной клик — переименовать"
          onDoubleClick={() => {
            active.current = true;
            setEditing(true);
          }}
        >
          {value}
        </span>
      );
    }
    return (
      <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
        <span className="min-w-0 truncate font-medium">{value}</span>
        <button
          type="button"
          title="переименовать"
          onClick={() => {
            active.current = true;
            setEditing(true);
          }}
          className="shrink-0 text-xs text-ink-soft/70 hover:text-ink-soft"
        >
          <Pencil size={13} />
        </button>
      </span>
    );
  }
  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={key}
      onBlur={commit}
      className="w-full max-w-md rounded-lg border border-brand px-2 py-1 text-sm focus:border-brand focus:outline-none"
    />
  );
}
