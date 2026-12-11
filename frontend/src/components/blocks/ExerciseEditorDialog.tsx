// Новый редактор упражнения: шаблон, вкладки, WYSIWYG-текст с инлайн-пропусками.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bold, ChevronDown, HelpCircle, Highlighter, Italic, Palette, Plus, Underline, X } from "lucide-react";
import RichTextEditor from "./RichTextEditor";
import { CATALOG, type CatalogItem } from "./catalog";
import { defaultBlock, GAP } from "./payloads";
import BlockBody, { HideEditorHeadingContext, type Draft } from "./editors";
import { TemplatePickerDialog } from "./TemplatePicker";
import type { Block, BlockType } from "../../types";

type Tab = "exercise" | "settings" | "stats";

const COLORS = ["#1f2937", "#d64545", "#2f80ed", "#27ae60", "#8e44ad", "#d97706"];
const HIGHLIGHTS = ["#fff3a3", "#b7f0c0", "#cfe4ff", "#ffd6e7", "#ffe0b2", "#e5e7eb"];

const HELP_TEXT = [
  "1. Введите текст упражнения.",
  "2. Выделите слово и нажмите «Сделать пропуском».",
  "Отметьте один или несколько правильных ответов — или оставьте без отметки, тогда ответы проверит учитель.",
];

export default function ExerciseEditorDialog({
  block,
  onClose,
  onSaved,
}: {
  block: Block;
  onClose: () => void;
  onSaved: (b: Block) => void;
}) {
  const [tab, setTab] = useState<Tab>("exercise");
  const [type, setType] = useState<BlockType>(block.type);
  const [draft, setDraft] = useState<Draft>({ payload: block.payload, answer: block.answer ?? null });
  const [maxAttempts, setMaxAttempts] = useState(block.maxAttempts ?? 3);
  const [hidden, setHidden] = useState(!!block.hidden);
  const [autoCheck, setAutoCheck] = useState<"during" | "after">(block.settings?.autoCheck ?? "during");
  const [timeLimitSec, setTimeLimitSec] = useState(block.settings?.timeLimitSec ?? 0);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [gapPopover, setGapPopover] = useState<{ index: number; x: number; y: number } | null>(null);
  const [newOption, setNewOption] = useState("");
  const [selectionButton, setSelectionButton] = useState<{ x: number; y: number } | null>(null);
  const [fmtPalette, setFmtPalette] = useState<null | "color" | "bg">(null);
  const savedRange = useRef<Range | null>(null);
  // перерисовываем DOM редактора только когда меняем структуру, а не на каждый ввод
  const [renderVersion, setRenderVersion] = useState(0);
  const editorRef = useRef<HTMLDivElement | null>(null);

  const templateId = useMemo(() => {
    const p = draft.payload as { mode?: string } | null;
    if (type === "cloze") return p?.mode === "select" ? "cloze_select" : "cloze_enter";
    return CATALOG.find((c) => c.blockType === type)?.id ?? type;
  }, [type, draft.payload]);
  const template = CATALOG.find((c) => c.id === templateId) ?? CATALOG[0];

  const cloze = type === "cloze" ? (draft.payload as { text: string; gaps: { hint: string; options: string[] | null }[] }) : null;
  const answers = ((draft.answer as { answers?: string[][] } | null)?.answers ?? []) as string[][];

  function chipLabel(index: number): string {
    const opts = (draft.payload as { gaps?: { options?: string[] | null }[] }).gaps?.[index]?.options ?? [];
    const correct = answers[index] ?? [];
    return correct[0] ?? opts[0] ?? "пропуск";
  }

  function buildChip(index: number): HTMLSpanElement {
    const chip = document.createElement("span");
    chip.dataset.gap = String(index);
    chip.contentEditable = "false";
    chip.className =
      "mx-1 inline-flex select-none items-center gap-2 rounded-[8px] border border-hairline bg-white px-2 py-[1px] align-middle text-[15px] text-ink hover:border-[#22b7e8]";
    const label = document.createElement("span");
    label.className = "truncate";
    label.textContent = chipLabel(index);
    const arrow = document.createElement("span");
    arrow.className = "text-[10px] text-ink-soft";
    arrow.textContent = "▼";
    chip.append(label, arrow);
    return chip;
  }

  // рекурсивно собираем текст и порядок пропусков
  function serializeDom(root: HTMLElement): { text: string; order: number[]; labels: string[] } {
    let text = "";
    const order: number[] = [];
    const labels: string[] = [];
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        text += node.nodeValue ?? "";
        return;
      }
      if (!(node instanceof HTMLElement)) return;
      if (node.dataset.gap !== undefined) {
        text += GAP;
        order.push(node.dataset.gap === "new" ? -1 : Number(node.dataset.gap));
        labels.push((node.textContent ?? "").replace(/▼/g, "").trim());
        return;
      }
      if (node.tagName === "BR") {
        text += "\n";
        return;
      }
      node.childNodes.forEach(walk);
    };
    root.childNodes.forEach(walk);
    return { text, order, labels };
  }

  // Богатая сериализация: форматирование (цвет/жирный) сохраняем, чипы → GAP.
  function serializeRich(): { text: string; order: number[]; labels: string[] } {
    const el = editorRef.current;
    if (!el) return { text: "", order: [], labels: [] };
    const clone = el.cloneNode(true) as HTMLElement;
    const chips = [...clone.querySelectorAll<HTMLElement>("[data-gap]")];
    const order: number[] = [];
    const labels: string[] = [];
    for (const chip of chips) {
      order.push(chip.dataset.gap === "new" ? -1 : Number(chip.dataset.gap));
      labels.push((chip.textContent ?? "").replace(/▼/g, "").trim());
      chip.replaceWith(document.createTextNode(GAP));
    }
    const text = clone.innerHTML.replace(/\s+$/g, "");
    return { text, order, labels };
  }

  // сериализуем редактор: тексты + GAP вместо чипов
  function serializeEditor(): string {
    const el = editorRef.current;
    if (!el) return "";
    let out = "";
    el.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) out += node.nodeValue ?? "";
      else if (node instanceof HTMLElement) {
        if (node.dataset.gap !== undefined) out += GAP;
        else if (node.tagName === "BR") out += "\n";
        else out += node.innerText ?? "";
      }
    });
    return out;
  }

  // смещения выделения в той же системе координат, что serializeEditor
  function selectionOffsets(): { start: number; end: number } | null {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return null;
    let pos = 0;
    let start = -1;
    let end = -1;
    const walk = (node: Node) => {
      if (start >= 0 && end >= 0) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.nodeValue ?? "").length;
        if (node === range.startContainer) start = pos + range.startOffset;
        if (node === range.endContainer) end = pos + range.endOffset;
        pos += len;
        return;
      }
      if (node instanceof HTMLElement) {
        if (node.dataset.gap !== undefined) {
          if (node === range.startContainer || node.contains(range.startContainer)) start = start >= 0 ? start : pos;
          if (node === range.endContainer || node.contains(range.endContainer)) end = end >= 0 ? end : pos + 1;
          pos += 1;
          return;
        }
        node.childNodes.forEach(walk);
      }
    };
    el.childNodes.forEach(walk);
    if (start < 0 || end < 0 || end <= start) return null;
    return { start, end };
  }

  function syncFromDom() {
    const el = editorRef.current;
    if (!el || !cloze) return;
    const { text, order, labels } = serializeRich();
    const gaps = order.map((i, k) => (i >= 0 ? cloze.gaps[i] ?? { hint: "", options: [] } : { hint: "", options: [labels[k]] }));
    const nextAnswers = order.map((i, k) => (i >= 0 ? answers[i] ?? [] : [labels[k]]));
    setDraft({ payload: { ...cloze, text, gaps }, answer: { answers: nextAnswers } });
  }

  function renderEditor() {
    const el = editorRef.current;
    if (!el || !cloze) return;
    el.innerHTML = "";
    const parts = String(cloze.text ?? "").split(GAP);
    parts.forEach((part, i) => {
      if (i > 0) el.appendChild(buildChip(i - 1));
      const span = document.createElement("span");
      span.innerHTML = part.replace(/\n/g, "<br>");
      el.appendChild(span);
    });
  }

  useEffect(() => {
    if (cloze) renderEditor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderVersion, type, templateId]);

  useEffect(() => {
    function onSelect() {
      const el = editorRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
        setSelectionButton(null);
        return;
      }
      const range = sel.getRangeAt(0);
      if (!el.contains(range.commonAncestorContainer)) {
        setSelectionButton(null);
        return;
      }
      savedRange.current = range.cloneRange();
      const rect = range.getBoundingClientRect();
      setSelectionButton({ x: rect.left + rect.width / 2, y: rect.top - 8 });
    }
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, []);

  function restoreRange() {
    const r = savedRange.current;
    if (r) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    editorRef.current?.focus();
  }

  function fmt(cmd: string, value?: string) {
    restoreRange();
    document.execCommand(cmd, false, value);
    syncFromDom();
  }

  function makeGapFromSelection() {
    const el = editorRef.current;
    const sel = window.getSelection();
    if (!el || !cloze || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return;
    const raw = sel.toString();
    const word = raw.trim();
    if (!word) return;

    // подрезаем выделение, чтобы пробелы остались в тексте
    const lead = raw.length - raw.trimStart().length;
    const trail = raw.length - raw.trimEnd().length;
    try {
      if (lead > 0) range.setStart(range.startContainer, range.startOffset + lead);
      if (trail > 0) range.setEnd(range.endContainer, range.endOffset - trail);
    } catch {
      // если выделение через узлы — оставляем как есть
    }

    const chip = document.createElement("span");
    chip.dataset.gap = "new";
    chip.contentEditable = "false";
    chip.className =
      "mx-1 inline-flex select-none items-center gap-2 rounded-[8px] border border-hairline bg-white px-2 py-[1px] align-middle text-[15px] text-ink";
    chip.textContent = word;
    range.deleteContents();
    range.insertNode(chip);
    sel.removeAllRanges();

    const payload = draft.payload as { text: string; gaps: { hint: string; options: string[] | null }[] };
    const { text, order, labels } = serializeRich();
    const gaps = order.map((i, k) => (i >= 0 ? payload.gaps[i] ?? { hint: "", options: [] } : { hint: "", options: [labels[k]] }));
    const nextAnswers = order.map((i, k) => (i >= 0 ? answers[i] ?? [] : [labels[k]]));

    setSelectionButton(null);
    setDraft({ payload: { ...payload, text, gaps }, answer: { answers: nextAnswers } });
    setRenderVersion((v) => v + 1);
  }

  function onEditorClick(e: React.MouseEvent) {
    const target = (e.target as HTMLElement).closest("[data-gap]") as HTMLElement | null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    setGapPopover({ index: Number(target.dataset.gap), x: rect.left, y: rect.bottom + 6 });
  }

  // вернуть слово на место пропуска и убрать пропуск
  function cancelGap(index: number) {
    const payload = draft.payload as { text: string; gaps: { hint: string; options: string[] | null }[] };
    const parts = String(payload.text).split(GAP);
    if (index < 0 || index >= parts.length - 1) return;
    const options = payload.gaps[index]?.options ?? [];
    const word = (answers[index] ?? [])[0] ?? options[0] ?? "";
    const before = parts[index] ?? "";
    const after = parts[index + 1] ?? "";
    const needsSpaceBefore = before.length > 0 && !/\s$/.test(before);
    const needsSpaceAfter = after.length > 0 && !/^\s/.test(after);
    const restored = (needsSpaceBefore ? " " : "") + word + (needsSpaceAfter ? " " : "");
    const pieces: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      pieces.push(parts[i]);
      if (i < parts.length - 1) pieces.push(i === index ? restored : GAP);
    }
    const nextText = pieces.join("");
    const gaps = payload.gaps.filter((_, i) => i !== index);
    const nextAnswers = answers.filter((_, i) => i !== index);
    setGapPopover(null);
    setDraft({ payload: { ...payload, text: nextText }, answer: { answers: nextAnswers } });
    setRenderVersion((v) => v + 1);
  }

  function addOption() {
    if (!gapPopover) return;
    const value = newOption.trim();
    if (!value) return;
    const opts = (draft.payload as { gaps: { options: string[] | null }[] }).gaps[gapPopover.index].options ?? [];
    if (opts.includes(value)) {
      setNewOption("");
      return;
    }
    setGapOptions(gapPopover.index, [...opts, value], answers[gapPopover.index] ?? []);
    setNewOption("");
  }

  function setGapOptions(index: number, options: string[], correct: string[]) {
    const payload = draft.payload as { text: string; gaps: { hint: string; options: string[] | null }[] };
    const gaps = payload.gaps.map((g, i) => (i === index ? { ...g, options } : g));
    const nextAnswers = answers.map((row, i) => (i === index ? correct : row));
    setDraft({ payload: { ...payload, gaps }, answer: { answers: nextAnswers } });
    setRenderVersion((v) => v + 1);
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const { api } = await import("../../api");
      const saved = await api.patch<Block>(`/api/blocks/${block.id}`, {
        type,
        payload: draft.payload,
        answer: draft.answer,
        maxAttempts,
      });
      const withSettings = await api.put<Block>(`/api/blocks/${block.id}/settings`, {
        hidden,
        autoCheck,
        timeLimitSec,
      });
      onSaved(withSettings ?? saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  const tabBtn = (key: Tab, title: string) => (
    <button
      onClick={() => setTab(key)}
      className={`-mb-px border-b-2 px-4 pb-3 text-[15px] font-semibold ${
        tab === key ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft hover:text-ink"
      }`}
    >
      {title}
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-[300] overflow-y-auto bg-white" role="dialog" aria-modal="true">
      <div className="mx-auto max-w-[1000px] px-6 pb-24 pt-6">
        <div className="flex items-start gap-2">
          <button
            onClick={() => setTemplateOpen(true)}
            className="inline-flex h-[42px] w-[520px] items-center gap-2 rounded-[10px] border border-hairline bg-white px-3 text-left text-[15px] font-semibold"
          >
            <span className="grid h-7 w-7 place-items-center rounded-[8px] bg-gradient-to-br from-[#c4b5fd] to-[#f0abfc] text-white">✦</span>
            <span className="min-w-0 flex-1 truncate">{template.title}</span>
            <ChevronDown size={18} className="text-ink-soft" />
          </button>

          <div className="group/help relative">
            <button
              onClick={() => setHelpOpen((v) => !v)}
              className="grid h-[42px] w-[42px] place-items-center rounded-full border border-hairline text-ink-soft hover:bg-page"
            >
              <HelpCircle size={20} />
            </button>
            {!helpOpen && (
              <span className="pointer-events-none absolute left-1/2 top-[48px] z-30 -translate-x-1/2 whitespace-nowrap rounded-[8px] bg-[#4b5060] px-3 py-2 text-[13px] font-medium text-white opacity-0 shadow-xl transition group-hover/help:opacity-100">
                Справка по упражнению
              </span>
            )}
          </div>

          <button
            onClick={onClose}
            className="grid h-[42px] w-[42px] place-items-center rounded-[10px] bg-[#f3f5f9] text-ink-soft hover:bg-hairline"
          >
            <X size={20} />
          </button>
        </div>

        <div className="mt-4 flex gap-2 border-b border-hairline">
          {tabBtn("exercise", "Упражнение")}
          {tabBtn("settings", "Настройки")}
          {tabBtn("stats", "Статистика")}
        </div>

        {tab === "exercise" && (
          <div className="mt-5">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <RichTextEditor
                  value={String((draft.payload as { heading?: string })?.heading ?? "")}
                  onChange={(heading) => setDraft({ ...draft, payload: { ...(draft.payload as object), heading } })}
                  placeholder="Заголовок упражнения"
                  minHeight={46}
                  compact
                />
              </div>
            </div>

            {type !== "audio" && type !== "divider" && (
              <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[14px] border border-sky-100 bg-sky-50/60 px-3 py-2.5 text-sm">
                <span className="inline-flex items-center gap-2 font-semibold text-ink">
                  <button
                    type="button"
                    onClick={() => setTimeLimitSec((v) => (v > 0 ? 0 : 300))}
                    aria-pressed={timeLimitSec > 0}
                    className={`relative h-6 w-11 rounded-full transition ${timeLimitSec > 0 ? "bg-[#22b7e8]" : "bg-ink-soft/30"}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${timeLimitSec > 0 ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                  ⏱ Время на выполнение
                </span>
                {timeLimitSec > 0 && (
                  <>
                    <span className="flex items-center gap-1">
                      <input type="number" min={0} max={180} value={Math.floor(timeLimitSec / 60)}
                        onChange={(e) => setTimeLimitSec(Math.max(0, Math.min(180, Number(e.target.value) || 0)) * 60 + (timeLimitSec % 60))}
                        className="w-16 rounded-[10px] border border-hairline bg-white px-2 py-1 text-center" />
                      <span className="text-ink-soft">мин</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <input type="number" min={0} max={59} value={timeLimitSec % 60}
                        onChange={(e) => setTimeLimitSec(Math.floor(timeLimitSec / 60) * 60 + Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
                        className="w-16 rounded-[10px] border border-hairline bg-white px-2 py-1 text-center" />
                      <span className="text-ink-soft">сек</span>
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-sky-700">
                      ⏱ {Math.floor(timeLimitSec / 60)}:{String(timeLimitSec % 60).padStart(2, "0")}
                    </span>
                  </>
                )}
              </div>
            )}
            {cloze ? (
              <div className="relative mt-4">
                <div
                  ref={editorRef}
                  contentEditable
                  suppressContentEditableWarning
                  onInput={syncFromDom}
                  onBlur={syncFromDom}
                  onClick={onEditorClick}
                  className="min-h-[140px] rounded-[14px] border border-hairline p-5 text-[17px] leading-9 outline-none focus:border-[#22b7e8]"
                />
                {selectionButton && (
                  <div
                    onMouseDown={(e) => e.preventDefault()}
                    style={{ left: selectionButton.x, top: selectionButton.y }}
                    className="fixed z-[400] -translate-x-1/2 -translate-y-full rounded-[8px] border border-hairline bg-white p-1 text-ink shadow-lg"
                  >
                    <div className="flex items-center gap-0.5">
                      <button type="button" title="Жирный" onClick={() => fmt("bold")} className="grid h-7 w-7 place-items-center rounded hover:bg-page"><Bold size={14} /></button>
                      <button type="button" title="Курсив" onClick={() => fmt("italic")} className="grid h-7 w-7 place-items-center rounded hover:bg-page"><Italic size={14} /></button>
                      <button type="button" title="Подчёркнутый" onClick={() => fmt("underline")} className="grid h-7 w-7 place-items-center rounded hover:bg-page"><Underline size={14} /></button>
                      <button type="button" title="Цвет текста" onClick={() => setFmtPalette(fmtPalette === "color" ? null : "color")} className={`grid h-7 w-7 place-items-center rounded hover:bg-page ${fmtPalette === "color" ? "bg-brand-soft text-brand-strong" : ""}`}><Palette size={14} /></button>
                      <button type="button" title="Выделение цветом" onClick={() => setFmtPalette(fmtPalette === "bg" ? null : "bg")} className={`grid h-7 w-7 place-items-center rounded hover:bg-page ${fmtPalette === "bg" ? "bg-brand-soft text-brand-strong" : ""}`}><Highlighter size={14} /></button>
                      <button
                        type="button"
                        onClick={makeGapFromSelection}
                        className="ml-1 rounded-[6px] bg-[#e8f6fd] px-2 py-1 text-[12px] font-semibold text-[#0e7490] hover:bg-[#d7eefb]"
                      >
                        [ ] Сделать пропуском
                      </button>
                    </div>
                    {fmtPalette && (
                      <div className="mt-1 flex items-center gap-1 border-t border-hairline pt-1">
                        {(fmtPalette === "color" ? COLORS : HIGHLIGHTS).map((c) => (
                          <button
                            key={c}
                            type="button"
                            title={c}
                            onClick={() => { fmt(fmtPalette === "color" ? "foreColor" : "hiliteColor", c); setFmtPalette(null); }}
                            className="h-5 w-5 rounded-full border border-black/10"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 rounded-[14px] border border-hairline p-5">
                <HideEditorHeadingContext.Provider value>
                  <BlockBody type={type} draft={draft} setDraft={setDraft} />
                </HideEditorHeadingContext.Provider>
              </div>
            )}
          </div>
        )}

                {tab === "settings" && (
          <div className="mt-2 max-w-[560px]">
            <div className="flex items-center justify-between border-b border-hairline/70 py-4">
              <span className="text-[15px] font-medium text-ink">Скрытое от ученика</span>
              <button type="button" onClick={() => setHidden((v) => !v)}
                className={`relative h-6 w-11 rounded-full transition ${hidden ? "bg-[#22b7e8]" : "bg-ink-soft/30"}`} aria-pressed={hidden}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${hidden ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-hairline/70 py-4">
              <span className="text-[15px] font-medium text-ink">Автопроверка ответов</span>
              <select value={autoCheck} onChange={(e) => setAutoCheck(e.target.value as "during" | "after")}
                className="w-72 rounded-[10px] border border-hairline bg-white px-3 py-2 text-[15px] focus:border-[#22b7e8] focus:outline-none">
                <option value="during">В процессе выполнения упражнения</option>
                <option value="after">После выполнения упражнения</option>
              </select>
            </div>

          </div>
        )}

        {tab === "stats" && (
          <div className="mt-8 rounded-[14px] border border-dashed border-hairline p-8 text-center text-[15px] text-ink-soft">
            Статистика по упражнению появится, когда ученики начнут его выполнять.
          </div>
        )}

        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>

      {helpOpen && (
        <div className="fixed inset-0 z-[350] grid place-items-center bg-black/30 px-4" onClick={() => setHelpOpen(false)}>
          <div
            className="w-full max-w-[380px] rounded-[12px] bg-white p-5 text-[15px] leading-relaxed shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {HELP_TEXT.map((line, i) => (
              <p key={i} className={i === 0 ? "" : "mt-3"}>
                {line}
              </p>
            ))}
          </div>
        </div>
      )}

      {gapPopover && (
        <>
          <span className="fixed inset-0 z-[340]" onClick={() => setGapPopover(null)} />
          <div
            style={{ left: gapPopover.x, top: gapPopover.y }}
            className="fixed z-[360] w-[300px] rounded-[10px] border border-hairline bg-white p-2 shadow-2xl"
          >
            <div className="flex items-center gap-1 px-1 pb-2">
              <span className="text-[14px] font-semibold text-ink-soft">Правильный ответ</span>
              <span className="group/q relative grid h-4 w-4 place-items-center rounded-full border border-[#22b7e8] text-[10px] font-bold text-[#22b7e8]">
                ?
                <span className="pointer-events-none absolute left-1/2 top-[22px] z-30 w-[270px] -translate-x-1/2 rounded-[8px] bg-[#4b5060] p-3 text-left text-[13px] font-medium leading-relaxed text-white opacity-0 shadow-xl transition group-hover/q:opacity-100">
                  Если вы хотите сделать пропуск который вручную проверяется учителем, то не отмечайте правильный ответ
                </span>
              </span>
            </div>
            {((draft.payload as { gaps?: { options?: string[] | null }[] }).gaps?.[gapPopover.index]?.options ?? []).map((opt) => {
              const checked = (answers[gapPopover.index] ?? []).includes(opt);
              const opts = (draft.payload as { gaps: { options: string[] | null }[] }).gaps[gapPopover.index].options ?? [];
              return (
                <div key={opt} className="flex items-center gap-2 rounded-[6px] px-1 py-1.5 hover:bg-[#f3f5f9]">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setGapOptions(
                        gapPopover.index,
                        opts,
                        e.target.checked
                          ? [...(answers[gapPopover.index] ?? []), opt]
                          : (answers[gapPopover.index] ?? []).filter((v) => v !== opt),
                      )
                    }
                    className="h-4 w-4"
                  />
                  <span className="min-w-0 flex-1 truncate text-[15px]">{opt}</span>
                  <button
                    onClick={() => setGapOptions(gapPopover.index, opts.filter((o) => o !== opt), (answers[gapPopover.index] ?? []).filter((v) => v !== opt))}
                    className="text-ink-soft/60 hover:text-red-500"
                  >
                    <X size={15} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => cancelGap(gapPopover.index)}
              className="mt-1 flex w-full items-center gap-1 rounded-[6px] border-t border-hairline px-1 pt-2 text-left text-[13px] font-semibold text-[#c2410c] hover:text-red-600"
            >
              <X size={14} /> Отменить пропуск (вернуть слово)
            </button>
            <div className="mt-1 flex items-center gap-1 border-t border-hairline pt-2">
              <button
                type="button"
                onClick={addOption}
                className="inline-flex shrink-0 items-center gap-1 rounded-[6px] px-1 text-[14px] font-semibold text-ink-soft hover:text-ink"
                title="Добавить вариант ответа"
              >
                <Plus size={15} /> Добавить вариант
              </button>
            </div>
            <input
              value={newOption}
              onChange={(e) => setNewOption(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addOption();
              }}
              placeholder="Новый вариант"
              className="mt-1 w-full rounded-[6px] border border-hairline px-2 py-1 text-[14px] outline-none focus:border-[#22b7e8]"
            />
          </div>
        </>
      )}

      {templateOpen && (
        <TemplatePickerDialog
          open
          value={templateId}
          onPick={(item: CatalogItem) => {
            const d = defaultBlock(item.blockType, item.variant);
            setType(item.blockType);
            setDraft({ payload: d.payload, answer: d.answer ?? null });
            setTemplateOpen(false);
          }}
          onClose={() => setTemplateOpen(false)}
        />
      )}

      <div className="fixed inset-x-0 bottom-0 border-t border-hairline bg-white px-6 py-4">
        <div className="mx-auto flex max-w-[1000px] gap-3">
          <button onClick={onClose} className="flex-1 rounded-[10px] bg-[#f3f5f9] py-3 text-[15px] font-bold text-ink hover:bg-hairline">
            Отмена
          </button>
          <button
            onClick={save}
            disabled={busy}
            className="flex-1 rounded-[10px] bg-[#22b7e8] py-3 text-[15px] font-bold text-white hover:bg-[#199cc7] disabled:opacity-60"
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
