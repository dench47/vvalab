// Словарь урока: двойной клик по слову, варианты перевода,
// добавление в личный словарь, список слов, «Все слова» и тренировка.
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpen, Check, ChevronRight, Eye, Flame, Pencil, Plus, Settings, Trash2, Volume2, X } from "lucide-react";
import { api, ApiError } from "../../api";

export type DictWord = {
  id: number;
  word: string;
  translation: string;
  status: "learning" | "learned";
  createdAt: string;
};

export type DictionaryApiBase = string;

function apiBase(role: "teacher" | "student", token?: string, studentId?: number | null): DictionaryApiBase {
  if (role === "student" && token) return `/api/s/${token}/dictionary`;
  // учитель работает со словарём выбранного ученика, а не со своим
  if (studentId) return `/api/students/${studentId}/dictionary`;
  return "/api/dictionary";
}

export function speakWord(word: string) {
  if (!word.trim()) return;
  try {
    void new Audio(`/api/tts?word=${encodeURIComponent(word.trim())}&lang=en`).play().catch(() => {});
  } catch {
    /* звук не критичен */
  }
}

export function useDictionary(role: "teacher" | "student", token?: string, studentId?: number | null) {
  const base = useMemo(() => apiBase(role, token, studentId), [role, token, studentId]);
  const [words, setWords] = useState<DictWord[]>([]);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    api.get<DictWord[]>(base)
      .then(setWords)
      .catch(() => {})
      .finally(() => setLoading(false));
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [base]);

  async function add(word: string, translation: string): Promise<{ item?: DictWord; duplicate?: boolean; error?: string }> {
    const w = word.trim();
    const t = translation.trim();
    if (!w || !t) return { error: "нужно слово и перевод" };
    try {
      const created = await api.post<DictWord>(base, { word: w, translation: t });
      setWords((prev) => {
        const idx = prev.findIndex((x) => x.id === created.id);
        if (idx >= 0) {
          const next = prev.slice();
          next[idx] = created;
          return next;
        }
        return [...prev, created];
      });
      return { item: created };
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) return { duplicate: true };
      return { error: e instanceof Error ? e.message : "не удалось добавить" };
    }
  }

  async function suggest(word: string): Promise<string[]> {
    try {
      const r = await api.get<{ translations: string[] }>(`${base}/translate?word=${encodeURIComponent(word)}`);
      return Array.isArray(r.translations) ? r.translations : [];
    } catch {
      return [];
    }
  }

  async function update(id: number, patch: { translation?: string; status?: "learning" | "learned" }) {
    try {
      const upd = await api.patch<DictWord>(`${base}/${id}`, patch);
      setWords((prev) => prev.map((x) => (x.id === id ? upd : x)));
      return upd;
    } catch {
      return null;
    }
  }

  async function remove(id: number) {
    try {
      await api.del(`${base}/${id}`);
      setWords((prev) => prev.filter((x) => x.id !== id));
    } catch {
      /* ignore */
    }
  }

  async function removeMany(ids: number[]) {
    await Promise.all(ids.map((id) => api.del(`${base}/${id}`).catch(() => null)));
    setWords((prev) => prev.filter((x) => !ids.includes(x.id)));
  }

  return { base, words, loading, load, add, suggest, update, remove, removeMany };
}

export type Dictionary = ReturnType<typeof useDictionary>;

function IconBtn({ title, children, onClick, className = "" }: { title: string; children: React.ReactNode; onClick?: () => void; className?: string }) {
  return (
    <button type="button" title={title} onClick={onClick} className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-page hover:text-ink ${className}`}>
      {children}
    </button>
  );
}

function useOutsideClose(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [ref, onClose]);
}

/* ── попап двойного клика по слову ───────────────────────────────────── */
export function DictPopover({
  word,
  x,
  y,
  dict,
  onClose,
  onAdded,
  onOpenDictionary,
  onEdit,
  onDuplicate,
}: {
  word: string;
  x: number;
  y: number;
  dict: Dictionary;
  onClose: () => void;
  onAdded: (word: string, translation: string) => void;
  onOpenDictionary?: () => void;
  onEdit?: () => void;
  onDuplicate: (word: string) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [translations, setTranslations] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  useOutsideClose(ref, onClose);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    dict.suggest(word).then((list) => {
      if (!alive) return;
      setTranslations(list);
      setLoading(false);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [word]);

  const left = Math.max(8, Math.min(x - 40, window.innerWidth - 370));
  const top = Math.max(8, Math.min(y + 14, window.innerHeight - 320));

  async function add(t: string) {
    if (!t.trim() || busy) return;
    setBusy(true);
    const result = await dict.add(word, t);
    setBusy(false);
    if (result.duplicate) {
      onDuplicate(word);
      onClose();
      return;
    }
    if (result.item) {
      onAdded(result.item.word, result.item.translation);
      onClose();
    }
  }

  return (
    <div ref={ref} className="fixed z-[1200] w-[350px] overflow-hidden rounded-[14px] bg-white shadow-[0_18px_50px_rgba(20,25,50,0.28)] ring-1 ring-black/5" style={{ left, top }}>
      <div className="flex items-center gap-2 px-3 pt-3">
        <IconBtn title="Произнести" onClick={() => speakWord(word)} className="text-[#6b4dff]">
          <Volume2 size={19} />
        </IconBtn>
        <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">{word}</span>
        <IconBtn title="Закрыть" onClick={onClose}><X size={16} /></IconBtn>
      </div>
      <div className="mt-1">
        {loading && <div className="px-4 py-3 text-sm text-ink-soft">Ищу перевод…</div>}
        {!loading && translations.map((t) => (
          <button key={t} onClick={() => void add(t)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[#f5f4ff]">
            <ListPlusIcon />
            <span className="text-[15px] text-ink">{t}</span>
          </button>
        ))}
        {!loading && (
          <form
            className="flex items-center gap-2 px-4 py-2"
            onSubmit={(e: FormEvent) => { e.preventDefault(); void add(custom); }}
          >
            {custom.trim() ? (
              <button type="submit" disabled={busy} title="Добавить в словарь" className="grid h-[18px] w-[18px] shrink-0 place-items-center text-[#22b7e8] disabled:opacity-50">
                <Plus size={18} />
              </button>
            ) : (
              <Pencil size={17} className="shrink-0 text-[#9aa1b4]" />
            )}
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="Свой вариант"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-[#a3a9ba]"
            />
          </form>
        )}
      </div>
      <div className="flex items-center justify-between border-t border-hairline px-3 py-2">
        {onEdit ? (
          <button onClick={() => { onClose(); onEdit(); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-strong hover:bg-page">Редактировать упражнение</button>
        ) : <span />}
        {onOpenDictionary && (
          <button onClick={() => { onClose(); onOpenDictionary(); }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-ink-soft hover:bg-page">
            <BookOpen size={13} /> Словарь
          </button>
        )}
      </div>
    </div>
  );
}

function ListPlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#22b7e8" strokeWidth="2" strokeLinecap="round" className="shrink-0">
      <path d="M4 6h10M4 12h7M4 18h7M18 12v6M15 15h6" />
    </svg>
  );
}

/* ── список слов / панель словаря ────────────────────────────────────── */
function WordList({
  words,
  dict,
  selected,
  toggle,
  selectAll,
  compact = false,
}: {
  words: DictWord[];
  dict: Dictionary;
  selected: Set<number>;
  toggle: (id: number) => void;
  selectAll?: () => void;
  compact?: boolean;
}) {
  const allOn = words.length > 0 && words.every((w) => selected.has(w.id));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-4 pb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
        <span>Всего слов {words.length}</span>
        {selectAll && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 normal-case tracking-normal">
            Выбрать все
            <input type="checkbox" checked={allOn} onChange={selectAll} className="h-4 w-4 rounded border-hairline accent-[#22b7e8]" />
          </label>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {words.length === 0 && <p className="px-3 py-8 text-center text-sm text-ink-soft">Словарь пока пуст.</p>}
        {words.map((w) => (
          <div key={w.id} className="group flex items-center gap-2 rounded-xl px-2 py-2 transition hover:bg-page">
            <IconBtn title="Произнести" onClick={() => speakWord(w.word)}><Volume2 size={18} /></IconBtn>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-ink">{w.word}</p>
              <p className="truncate text-[13px] text-ink-soft">{w.translation}</p>
            </div>
            <input type="checkbox" checked={selected.has(w.id)} onChange={() => toggle(w.id)} className="h-4 w-4 shrink-0 rounded border-hairline accent-[#22b7e8]" />
          </div>
        ))}
      </div>
    </div>
  );
}

function AddWordForm({ dict, onAdded, onDuplicate }: { dict: Dictionary; onAdded: (word: string, translation: string) => void; onDuplicate: (word: string) => void }) {
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const w = word.trim();
    if (!w || busy) return;
    setBusy(true);
    const list = await dict.suggest(w);
    if (list.length) {
      const result = await dict.add(w, list[0]);
      if (result.duplicate) onDuplicate(w);
      else if (result.item) onAdded(result.item.word, result.item.translation);
      if (result.item || result.duplicate) setWord("");
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="mx-3 mb-2 flex items-center gap-2 rounded-[10px] border border-hairline px-3 py-2">
      <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="Добавить слово" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#a3a9ba]" />
      <button type="submit" disabled={!word.trim() || busy} className="grid h-8 w-9 shrink-0 place-items-center rounded-[8px] bg-[#7bd5f5] text-white disabled:opacity-50">
        <ArrowRight size={17} />
      </button>
    </form>
  );
}

export function DictionaryPanel({ dict, onClose, onAdded, onAll, onTrain, onDuplicate }: { dict: Dictionary; onClose: () => void; onAdded: (word: string, translation: string) => void; onAll: (words: DictWord[]) => void; onTrain: (words: DictWord[]) => void; onDuplicate: (word: string) => void }) {
  const [tab, setTab] = useState<"learning" | "learned">("learning");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const learning = useMemo(() => dict.words.filter((w) => w.status === "learning"), [dict.words]);
  const learned = useMemo(() => dict.words.filter((w) => w.status === "learned"), [dict.words]);
  const current = tab === "learning" ? learning : learned;
  const chosen = useMemo(() => dict.words.filter((w) => selected.has(w.id)), [dict.words, selected]);
  const toggle = (id: number) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const learnList = chosen.length ? chosen : learning;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onMouseDown={onClose}>
      <div className="flex h-full w-full max-w-[430px] flex-col bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pb-2 pt-5">
          <h3 className="text-[26px] font-black tracking-tight">Словарь</h3>
          <button onClick={onClose} className="rounded-full p-1 text-ink-soft hover:bg-page"><X size={22} /></button>
        </div>
        <div className="flex gap-5 border-b border-hairline px-5">
          {(["learning", "learned"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 pb-3 text-[15px] font-semibold ${tab === t ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft"}`}>
              {t === "learning" ? "На изучении" : "Изучено"}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between px-5 py-3">
          <button onClick={() => onTrain(learnList)} className="rounded-[10px] bg-[#2fc7f7] px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#1fb8e8]">Учить слова</button>
        </div>
        <AddWordForm dict={dict} onAdded={onAdded} onDuplicate={onDuplicate} />
        <WordList words={current} dict={dict} selected={selected} toggle={toggle} selectAll={() => setSelected((prev) => (prev.size === current.length ? new Set() : new Set(current.map((w) => w.id))))} />
        <div className="flex gap-3 border-t border-hairline p-3">
          <button onClick={() => onAll(dict.words)} className="flex-1 rounded-[10px] bg-page px-3 py-2.5 text-sm font-bold text-ink-soft hover:bg-hairline">Все слова</button>
          <button
            disabled={selected.size === 0}
            onClick={() => {
              const ids = [...selected];
              void dict.removeMany(ids);
              setSelected(new Set());
            }}
            title={selected.size ? "Удалить выбранные слова" : "Отметьте слова галочками"}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-[10px] bg-red-50 px-3 py-2.5 text-sm font-bold text-red-500 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:bg-page disabled:text-ink-soft/40"
          >
            <Trash2 size={16} /> Удалить{selected.size > 0 ? ` (${selected.size})` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AllWordsDialog({ words, dict, onClose, onTrain, onAdded, onDuplicate }: { words: DictWord[]; dict: Dictionary; onClose: () => void; onTrain: (words: DictWord[]) => void; onAdded: (word: string, translation: string) => void; onDuplicate: (word: string) => void }) {
  const [tab, setTab] = useState<"learning" | "learned">("learning");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const learning = words.filter((w) => w.status === "learning");
  const learned = words.filter((w) => w.status === "learned");
  const current = tab === "learning" ? learning : learned;
  const toggle = (id: number) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const chosen = words.filter((w) => selected.has(w.id));
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/40 p-4" onMouseDown={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-[760px] flex-col overflow-hidden rounded-[22px] bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-7 pb-2 pt-6">
          <h3 className="text-[30px] font-black tracking-tight">Словарь</h3>
          <button onClick={onClose} className="rounded-full p-1 text-ink-soft hover:bg-page"><X size={24} /></button>
        </div>
        <div className="flex gap-6 border-b border-hairline px-7">
          {(["learning", "learned"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 pb-3 text-[16px] font-semibold ${tab === t ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft"}`}>
              {t === "learning" ? "На изучении" : "Изучено"}
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-4 px-7 py-4">
          <button onClick={() => onTrain(chosen.length ? chosen : current)} className="rounded-[10px] bg-[#2fc7f7] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#1fb8e8]">Учить слова</button>
          <div className="min-w-[240px] flex-1"><AddWordForm dict={dict} onAdded={onAdded} onDuplicate={onDuplicate} /></div>
        </div>
        <WordList words={current} dict={dict} selected={selected} toggle={toggle} selectAll={() => setSelected((prev) => (prev.size === current.length ? new Set() : new Set(current.map((w) => w.id))))} />
        <div className="h-4" />
      </div>
    </div>
  );
}

/* ── тренировка слов ─────────────────────────────────────────────────── */
type TrainMode = "review" | "choice" | "match" | "letters";

const MODES: { id: TrainMode; title: string; desc: string }[] = [
  { id: "review", title: "Просмотр изучаемых слов", desc: "Ознакомление со всеми словами которые будут тренироваться" },
  { id: "choice", title: "Выбор правильного перевода", desc: "Необходимо выбрать к слову один из трех вариантов перевода" },
  { id: "match", title: "Найти пару", desc: "Сопоставить слова с их переводом или определениями" },
  { id: "letters", title: "Составление слов из букв", desc: "Составить слово или фразу из букв" },
];

function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function ModePreview({ mode }: { mode: TrainMode }) {
  if (mode === "review") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center rounded-[10px] bg-white px-3 shadow-[0_8px_22px_rgba(30,40,80,0.12)]">
        <span className="text-[22px] leading-none text-[#35c9a0]">🔊</span>
        <span className="mt-1 text-[12px] font-black tracking-wide text-[#596074]">PROGRESS</span>
        <span className="text-[9px] text-[#9aa1b4]">Прогресс</span>
      </div>
    );
  }
  if (mode === "choice") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center rounded-[10px] bg-white px-2 shadow-[0_8px_22px_rgba(30,40,80,0.12)]">
        <span className="text-[12px] font-black tracking-wide text-[#596074]">PROGRESS</span>
        <div className="mt-2 flex items-center gap-1">
          <span className="rounded-full bg-[#ff8aa4] px-2 py-[2px] text-[9px] font-bold text-white">Память</span>
          <span className="rounded-full bg-[#8fe5c4] px-2 py-[2px] text-[9px] font-bold text-[#1e7a54]">Прогресс</span>
        </div>
        <div className="mt-1 flex w-full justify-around text-[10px] font-bold">
          <span className="text-rose-400">✕</span><span className="text-emerald-500">✓</span>
        </div>
      </div>
    );
  }
  if (mode === "match") {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 rounded-[10px] bg-white px-2 shadow-[0_8px_22px_rgba(30,40,80,0.12)]">
        <div className="flex items-center gap-1">
          <span className="rounded-full bg-[#f0f1f6] px-2 py-[2px] text-[9px] font-semibold text-[#7f8598]">Memory</span>
          <span className="rounded-full bg-[#8fe5c4] px-2 py-[2px] text-[9px] font-bold text-[#1e7a54]">Прогресс</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="rounded-full bg-[#8fe5c4] px-2 py-[2px] text-[9px] font-bold text-[#1e7a54]">Progress</span>
          <span className="rounded-full bg-[#f0f1f6] px-2 py-[2px] text-[9px] font-semibold text-[#7f8598]">Память</span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full w-full flex-col items-center justify-center rounded-[10px] bg-white px-2 shadow-[0_8px_22px_rgba(30,40,80,0.12)]">
      <span className="text-[12px] font-black tracking-wide text-[#596074]">PROGRESS</span>
      <div className="mt-2 flex gap-1">
        {["P", "R", "O", "", "", ""].map((c, i) => (
          <span key={i} className="grid h-4 w-4 place-items-center rounded-[3px] border border-[#cbd2df] bg-white text-[8px] font-bold text-[#596074]">{c}</span>
        ))}
      </div>
    </div>
  );
}

function ModePicker({
  selected,
  onCancel,
  onSave,
}: {
  selected: TrainMode[];
  onCancel: () => void;
  onSave: (list: TrainMode[]) => void;
}) {
  const [draft, setDraft] = useState<TrainMode[]>(selected);
  const toggle = (m: TrainMode) => setDraft((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));
  return (
    <div className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-[760px] overflow-hidden rounded-[22px] bg-white shadow-2xl">
        <div className="flex items-center justify-between px-8 pb-2 pt-7">
          <h3 className="text-[30px] font-black tracking-tight text-[#3c4050]">Выбор режимов</h3>
          <button onClick={onCancel} className="rounded-full p-1 text-[#c2c6d1] hover:bg-page"><X size={28} /></button>
        </div>
        <div className="space-y-3 px-8 py-3">
          {MODES.map((m) => {
            const on = draft.includes(m.id);
            return (
              <label key={m.id} className="flex cursor-pointer items-center gap-5 rounded-[14px] py-2">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(m.id)}
                  className="h-[22px] w-[22px] shrink-0 rounded-[6px] border border-[#c7d2e0] accent-[#45c9f0]"
                />
                <div className="h-[92px] w-[172px] shrink-0 rounded-[12px] bg-[#f4f5fa] p-2">
                  <ModePreview mode={m.id} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[18px] font-bold text-[#3c4050]">{m.title}</p>
                  <p className="mt-1 text-[15px] leading-5 text-[#9aa1b4]">{m.desc}</p>
                </div>
              </label>
            );
          })}
        </div>
        <div className="flex justify-center gap-6 px-8 pb-8 pt-4">
          <button onClick={onCancel} className="min-w-[170px] rounded-[10px] bg-page px-6 py-3 text-[16px] font-bold text-[#9aa1b4] hover:bg-hairline">Отмена</button>
          <button
            disabled={draft.length === 0}
            onClick={() => onSave(draft)}
            className="min-w-[170px] rounded-[10px] bg-[#35c9f7] px-6 py-3 text-[16px] font-bold text-white shadow-[0_6px_18px_rgba(53,201,247,0.35)] hover:bg-[#1fb8e8] disabled:opacity-50"
          >Сохранить</button>
        </div>
      </div>
    </div>
  );
}

export function WordTrainingDialog({ words, dict, onClose }: { words: DictWord[]; dict: Dictionary; onClose: () => void }) {
  const learning = words.filter((w) => w.status === "learning");
  const pool = learning.length ? learning : words.slice();
  const [count, setCount] = useState(Math.min(5, Math.max(1, pool.length)));
  const [modes, setModes] = useState<TrainMode[]>(MODES.map((m) => m.id));
  const [picker, setPicker] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [phase, setPhase] = useState<"setup" | "run" | "done">("setup");
  const [queue, setQueue] = useState<DictWord[]>([]);
  const [modeIdx, setModeIdx] = useState(0);
  const [wordIdx, setWordIdx] = useState(0);
  const [checked, setChecked] = useState<null | boolean>(null);
  const [answer, setAnswer] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [interstitial, setInterstitial] = useState<{ next: number } | null>(null);
  const [selectedLeft, setSelectedLeft] = useState<number | null>(null);
  const [selectedRight, setSelectedRight] = useState<number | null>(null);
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [built, setBuilt] = useState("");
  const [letters, setLetters] = useState<string[]>([]);
  const [flash, setFlash] = useState<"ok" | "no" | null>(null);
  const current = queue[wordIdx];
  const mode = modes[modeIdx] ?? "review";
  const totalSteps = queue.length * Math.max(1, modes.length);
  const doneSteps = queue.length * modeIdx + wordIdx;

  function start() {
    const q = shuffle(pool).slice(0, Math.max(1, Math.min(count, pool.length)));
    setQueue(q); setModeIdx(0); setWordIdx(0); setChecked(null); setAnswer(""); setPhase("run");
    setMatched(new Set()); setBuilt(""); setSelectedLeft(null); setSelectedRight(null); setFlash(null);
    setRevealed(false); setInterstitial(null);
  }

  function resetWord(kind: TrainMode, word?: DictWord) {
    setChecked(null); setAnswer(""); setBuilt(""); setFlash(null); setRevealed(false);
    setSelectedLeft(null); setSelectedRight(null);
    if (kind === "letters" && word) setLetters(shuffle(word.word.replace(/\s+/g, "").split("")));
    if (kind === "review") setMatched(new Set());
  }

  function advanceMode() {
    const next = modeIdx + 1;
    if (next >= modes.length) {
      void Promise.all(queue.map((w) => dict.update(w.id, { status: "learned" })));
      setPhase("done");
      return;
    }
    setInterstitial({ next });
  }

  function continueInterstitial() {
    if (!interstitial) return;
    const next = interstitial.next;
    setModeIdx(next);
    setWordIdx(0);
    setMatched(new Set());
    resetWord(modes[next], queue[0]);
    setInterstitial(null);
  }

  function prevReviewWord() {
    if (wordIdx <= 0) return;
    const next = wordIdx - 1;
    setWordIdx(next);
    setRevealed(false);
  }

  function advanceWord() {
    if (wordIdx + 1 >= queue.length) { advanceMode(); return; }
    const next = wordIdx + 1;
    setWordIdx(next);
    resetWord(mode, queue[next]);
  }

  const choices = useMemo(() => {
    if (!current) return [];
    const others = shuffle(pool.filter((w) => w.id !== current.id).map((w) => w.translation)).slice(0, 2);
    return shuffle([current.translation, ...others]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, pool.length, wordIdx]);

  const matchLeft = useMemo(() => (mode === "match" ? shuffle(queue) : []), [mode, queue]);
  const matchRight = useMemo(() => (mode === "match" ? shuffle(queue) : []), [mode, queue]);

  useEffect(() => {
    if (phase === "run" && mode === "letters" && current && letters.length === 0) {
      setLetters(shuffle(current.word.replace(/\s+/g, "").split("")));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, mode, wordIdx]);

  return (
    <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-[#fbfbff] p-4">
      <div className="relative flex max-h-[92vh] w-full max-w-[820px] flex-col overflow-y-auto rounded-[22px] border border-hairline bg-white p-8 shadow-[0_30px_90px_rgba(20,25,50,0.16)]">
        <button onClick={() => { if (phase === "run") setConfirmClose(true); else onClose(); }} className="absolute right-5 top-5 rounded-full p-1 text-ink-soft hover:bg-page"><X size={24} /></button>
        {phase === "run" && !interstitial && (
          <div className="mb-2 flex flex-col items-center">
            <span className="rounded-full bg-[#d9c8ff] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#7a55d6]">Шаг {modeIdx + 1} из {modes.length}</span>
            <p className="mt-1 text-[15px] font-semibold text-[#596074]">{MODES.find((m) => m.id === mode)?.title}</p>
            <div className="mt-3 flex items-center gap-1.5">
              {modes.map((_, i) => (
                <span key={i} className={`h-2 w-2 rounded-full ${i < modeIdx ? "bg-[#66dfa1]" : i === modeIdx ? "bg-[#35c9f7]" : "bg-[#e2e5ec]"}`} />
              ))}
            </div>
          </div>
        )}
        {phase === "setup" && (
          <div className="flex flex-col items-center py-6 text-center">
            <span className="text-[58px] leading-none">🔥</span>
            <h3 className="mt-3 text-[32px] font-black tracking-tight text-[#3c4050]">Word training</h3>
            <p className="mt-1 text-[15px] text-[#9aa1b4]">Слов на изучении: {pool.length}</p>
            <p className="mt-9 text-[15px] font-semibold text-[#3c4050]">Выберите кол-во слов</p>
            <div className="mt-4 flex items-center gap-7">
              <button onClick={() => setCount((c) => Math.max(1, c - 1))} className="grid h-10 w-10 place-items-center rounded-full text-3xl font-light text-[#7f8598] hover:bg-page">−</button>
              <span className="w-12 text-[42px] font-black text-[#3c4050]">{count}</span>
              <button onClick={() => setCount((c) => Math.min(Math.max(1, pool.length), c + 1))} className="grid h-10 w-10 place-items-center rounded-full text-3xl font-light text-[#7f8598] hover:bg-page">+</button>
            </div>
            <button onClick={() => setPicker(true)} className="mt-7 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[15px] font-semibold text-[#9aa1b4] hover:bg-page">
              <Settings size={17} /> {modes.length} {modes.length === 1 ? "режим" : modes.length < 5 ? "режима" : "режимов"}
            </button>
            <button disabled={!pool.length} onClick={start} className="mt-9 rounded-[12px] bg-[#35c9f7] px-11 py-4 text-[17px] font-bold text-white shadow-[0_8px_24px_rgba(53,201,247,0.45)] hover:bg-[#1fb8e8] disabled:opacity-40">Начать тренировку</button>
          </div>
        )}
        {phase === "run" && !interstitial && mode === "review" && current && (
          <div className="flex flex-col items-center pb-2">
            <div className="mt-3 w-full max-w-[640px] overflow-hidden rounded-[14px] border border-hairline bg-white shadow-[0_8px_30px_rgba(30,40,80,0.06)]">
              <button onClick={() => speakWord(current.word)} className="flex w-full flex-col items-center px-6 pb-12 pt-16 text-center">
                <Volume2 size={54} className="text-[#35c9f7]" />
                <span className="mt-5 text-[38px] font-black tracking-tight text-[#3c4050]">{current.word}</span>
              </button>
              <button
                onClick={() => setRevealed(true)}
                className="flex min-h-[62px] w-full items-center justify-center bg-[#464b59] px-4 py-3 text-[15px] font-bold text-white"
              >
                {revealed ? current.translation : "Нажмите, чтобы увидеть перевод 👇"}
              </button>
            </div>
            <div className="mt-4 flex w-full max-w-[640px] gap-3">
              <button disabled={wordIdx === 0} onClick={prevReviewWord} className="flex-1 rounded-[10px] bg-page px-5 py-3 text-[15px] font-bold text-[#9aa1b4] hover:bg-hairline disabled:opacity-50">← Назад</button>
              <button onClick={advanceWord} className="flex-1 rounded-[10px] bg-[#35c9f7] px-5 py-3 text-[15px] font-bold text-white hover:bg-[#1fb8e8]">Дальше →</button>
            </div>
          </div>
        )}
        {phase === "run" && mode === "choice" && current && (
          <div className="flex flex-col items-center py-2">
            <div className="mb-3 flex w-full items-center justify-between text-xs font-semibold text-ink-soft">
              <span>Выбор правильного перевода</span>
              <span>{wordIdx + 1} / {queue.length}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-page"><div className="h-full rounded-full bg-[#35c9f7] transition-all" style={{ width: `${((doneSteps + 0.2) / totalSteps) * 100}%` }} /></div>
            <div className="mt-9 flex items-center gap-3">
              <button onClick={() => speakWord(current.word)} className="grid h-10 w-10 place-items-center rounded-full bg-[#f1f0ff] text-[#6b4dff]"><Volume2 size={19} /></button>
              <span className="text-[34px] font-black tracking-tight text-[#3c4050]">{current.word}</span>
            </div>
            <div className="mt-8 w-full max-w-[440px] space-y-2">
              {choices.map((c) => (
                <button key={c} disabled={checked !== null} onClick={() => {
                  const ok = c === current.translation;
                  setChecked(ok); setFlash(ok ? "ok" : "no");
                  if (ok) void dict.update(current.id, { status: "learned" });
                  window.setTimeout(() => advanceWord(), ok ? 450 : 1100);
                }} className={`w-full rounded-xl border px-4 py-3 text-left text-[16px] font-semibold transition ${checked === null ? "border-hairline hover:border-[#35c9f7]" : c === current.translation ? "border-emerald-400 bg-emerald-50 text-emerald-700" : "border-rose-300 bg-rose-50 text-rose-600"}`}>{c}</button>
              ))}
            </div>
            {flash === "no" && <p className="mt-3 text-sm font-semibold text-rose-500">Правильно: {current.translation}</p>}
          </div>
        )}
        {phase === "run" && mode === "match" && (
          <div className="flex flex-col items-center py-2">
            <div className="mb-3 flex w-full items-center justify-between text-xs font-semibold text-ink-soft">
              <span>Найти пару</span>
              <span>{matched.size} / {queue.length}</span>
            </div>
            <div className="mt-7 grid w-full max-w-[620px] grid-cols-2 gap-8">
              <div className="space-y-2">
                {matchLeft.map((w) => (
                  <button key={"l" + w.id} disabled={matched.has(w.id)} onClick={() => setSelectedLeft(w.id)} className={`w-full rounded-xl border px-3 py-2.5 text-left text-[15px] font-semibold transition ${matched.has(w.id) ? "border-emerald-300 bg-emerald-50 text-emerald-700 opacity-60" : selectedLeft === w.id ? "border-[#35c9f7] bg-[#eaf9ff]" : "border-hairline hover:border-[#35c9f7]"}`}>{w.word}</button>
                ))}
              </div>
              <div className="space-y-2">
                {matchRight.map((w) => (
                  <button key={"r" + w.id} disabled={matched.has(w.id)} onClick={() => {
                    setSelectedRight(w.id);
                    if (selectedLeft === null) return;
                    if (selectedLeft === w.id) {
                      setMatched((prev) => new Set(prev).add(w.id));
                      setSelectedLeft(null); setSelectedRight(null);
                      if (matched.size + 1 >= queue.length) window.setTimeout(() => { setMatched(new Set()); advanceMode(); }, 500);
                    } else {
                      setFlash("no");
                      window.setTimeout(() => { setSelectedLeft(null); setSelectedRight(null); setFlash(null); }, 600);
                    }
                  }} className={`w-full rounded-xl border px-3 py-2.5 text-left text-[15px] font-semibold transition ${matched.has(w.id) ? "border-emerald-300 bg-emerald-50 text-emerald-700 opacity-60" : selectedRight === w.id ? "border-[#35c9f7] bg-[#eaf9ff]" : "border-hairline hover:border-[#35c9f7]"}`}>{w.translation}</button>
                ))}
              </div>
            </div>
          </div>
        )}
        {phase === "run" && mode === "letters" && current && (
          <div className="flex flex-col items-center py-2">
            <div className="mb-3 flex w-full items-center justify-between text-xs font-semibold text-ink-soft">
              <span>Составление слов из букв</span>
              <span>{wordIdx + 1} / {queue.length}</span>
            </div>
            <button onClick={() => speakWord(current.word)} className="mt-7 grid h-11 w-11 place-items-center rounded-full bg-[#f1f0ff] text-[#6b4dff]"><Volume2 size={20} /></button>
            <p className="mt-3 text-[17px] font-semibold text-[#3c4050]">{current.translation}</p>
            <div className="mt-5 flex min-h-[48px] flex-wrap justify-center gap-1.5 rounded-xl border border-hairline px-3 py-2">
              {built.split("").map((c, i) => (
                <button key={i} onClick={() => setBuilt((v) => v.slice(0, i) + v.slice(i + 1))} className="grid h-9 w-8 place-items-center rounded-[6px] bg-[#eaf9ff] text-[16px] font-bold text-[#1497bd]">{c}</button>
              ))}
              {!built && <span className="px-2 py-1.5 text-sm text-ink-soft">Соберите слово</span>}
            </div>
            <div className="mt-5 flex max-w-[460px] flex-wrap justify-center gap-2">
              {letters.map((c, i) => (
                <button key={i} onClick={() => { setBuilt((v) => v + c); setLetters((prev) => prev.filter((_, j) => j !== i)); }} className="grid h-9 w-8 place-items-center rounded-[6px] border border-hairline bg-white text-[16px] font-bold text-[#3c4050] hover:border-[#35c9f7]">{c}</button>
              ))}
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={() => { const last = built.slice(-1); setBuilt((v) => v.slice(0, -1)); if (last) setLetters((prev) => [...prev, last]); }} disabled={!built} className="rounded-full bg-page px-5 py-2.5 text-sm font-bold text-ink-soft disabled:opacity-40">Стереть</button>
              <button onClick={() => {
                const ok = built.toLowerCase() === current.word.replace(/\s+/g, "").toLowerCase();
                setChecked(ok); setFlash(ok ? "ok" : "no");
                if (ok) { void dict.update(current.id, { status: "learned" }); window.setTimeout(() => advanceWord(), 450); }
                else window.setTimeout(() => { setChecked(null); setFlash(null); setBuilt(""); setLetters(shuffle(current.word.replace(/\s+/g, "").split(""))); }, 900);
              }} className="rounded-full bg-[#35c9f7] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#1fb8e8]">Проверить</button>
            </div>
            {flash === "no" && <p className="mt-3 text-sm font-semibold text-rose-500">Попробуйте ещё раз</p>}
          </div>
        )}
        {phase === "run" && interstitial && (
          <div className="flex flex-col items-center py-12 text-center">
            <span className="text-[58px] leading-none">🔥</span>
            <h3 className="mt-4 text-[28px] font-black text-[#3c4050]">Так держать!</h3>
            <p className="mt-2 text-[16px] text-[#596074]">{interstitial.next === modes.indexOf("choice") ? "Переходим к выбору правильного слова" : interstitial.next === modes.indexOf("match") ? "Переходим к поиску пары" : interstitial.next === modes.indexOf("letters") ? "Переходим к составлению слов из букв" : "Переходим к следующему шагу"}</p>
            <div className="mt-7 flex items-center gap-1.5">
              {modes.map((_, i) => (
                <span key={i} className={`h-2 w-2 rounded-full ${i <= interstitial.next ? "bg-[#35c9f7]" : "bg-[#e2e5ec]"}`} />
              ))}
            </div>
            <button onClick={continueInterstitial} className="mt-8 rounded-[10px] bg-[#35c9f7] px-7 py-3 text-[16px] font-bold text-white hover:bg-[#1fb8e8]">Следующий шаг</button>
          </div>
        )}
        {phase === "done" && (
          <div className="flex flex-col items-center py-12 text-center">
            <span className="text-[58px]">🔥</span>
            <h3 className="mt-4 text-[28px] font-black">Тренировка завершена</h3>
            <p className="mt-2 text-sm text-ink-soft">Слов пройдено: {queue.length}</p>
            <button onClick={onClose} className="mt-8 rounded-full bg-[#35c9f7] px-10 py-3 text-[16px] font-bold text-white hover:bg-[#1fb8e8]">Готово</button>
          </div>
        )}
        {picker && <ModePicker selected={modes} onCancel={() => setPicker(false)} onSave={(list) => { setModes(list); setPicker(false); }} />}
        {confirmClose && (
          <div className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-[430px] rounded-[20px] bg-white px-7 py-8 text-center shadow-2xl">
              <h3 className="text-[22px] font-black text-[#3c4050]">Прервать тренировку?</h3>
              <p className="mt-2 text-[15px] leading-6 text-[#7f8598]">Прогресс этой тренировки не сохранится.</p>
              <div className="mt-7 flex gap-3">
                <button onClick={() => setConfirmClose(false)} className="flex-1 rounded-[10px] bg-page px-4 py-3 text-[15px] font-bold text-[#7f8598] hover:bg-hairline">Остаться</button>
                <button onClick={onClose} className="flex-1 rounded-[10px] bg-[#35c9f7] px-4 py-3 text-[15px] font-bold text-white hover:bg-[#1fb8e8]">Прервать</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── «слово уже добавлено» ───────────────────────────────────────────── */
export function DuplicateWordDialog({ word, teacher, onClose }: { word: string; teacher: boolean; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[1450] flex items-center justify-center bg-black/40 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-[540px] overflow-hidden rounded-[16px] bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="h-1.5 w-full bg-gradient-to-r from-[#35c9f7] to-[#7bd5f5]" />
        <div className="relative px-8 pb-8 pt-7 text-center">
          <button onClick={onClose} className="absolute right-5 top-4 rounded-full p-1 text-[#c2c6d1] hover:bg-page"><X size={24} /></button>
          <span className="mx-auto grid h-[96px] w-[96px] place-items-center rounded-full bg-gradient-to-br from-[#4aa8ff] to-[#66b9ff] text-[44px] font-black text-white shadow-lg">i</span>
          <h3 className="mt-5 text-[28px] font-black leading-tight text-[#3c4050]">Слово уже добавлено</h3>
          <p className="mx-auto mt-3 max-w-[360px] text-[17px] leading-7 text-[#596074]">
            {teacher ? "Это слово уже было добавлено в словарь ученика" : "Это слово уже было добавлено в ваш словарь"}
          </p>
          <p className="mt-1 text-sm font-semibold text-[#9aa1b4]">{word}</p>
          <button onClick={onClose} className="mt-6 min-w-[220px] rounded-[10px] bg-[#35c9f7] px-8 py-3 text-[16px] font-bold text-white hover:bg-[#1fb8e8]">Хорошо</button>
        </div>
      </div>
    </div>
  );
}

/* ── тост «добавлено в словарь» ──────────────────────────────────────── */
export function DictionaryToast({ word, translation }: { word: string; translation: string }) {
  return (
    <div className="fixed bottom-5 left-5 z-[1400] flex w-[330px] items-start gap-3 rounded-[16px] bg-[#626779] px-4 py-4 text-white shadow-2xl">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#f3d7fa] text-[#d64fe0]">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h10M4 10h7M4 15h7" /><path d="M14 14l2 2 4-4" /></svg>
      </span>
      <div className="min-w-0">
        <p className="text-[15px] font-bold">Добавлено в словарь</p>
        <p className="mt-0.5 truncate text-sm font-semibold text-white">{word}</p>
        <p className="truncate text-sm text-white/70">{translation}</p>
      </div>
    </div>
  );
}

export { ChevronRight };
