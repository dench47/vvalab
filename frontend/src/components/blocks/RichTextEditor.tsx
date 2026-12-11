import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bold, Italic, Underline, Strikethrough, Palette, Highlighter, List, ListOrdered, AlignLeft, AlignCenter, AlignRight, Link2, ImagePlus, Table2, Eraser } from "lucide-react";
import { api } from "../../api";
import type { MediaUpload } from "../../types";

const COLORS = ["#1f2937", "#d64545", "#2f80ed", "#27ae60", "#8e44ad", "#d97706", "#ffffff"];
const HIGHLIGHTS = ["#fff3a3", "#b7f0c0", "#cfe4ff", "#ffd6e7", "#ffe0b2", "#e5e7eb", "#ffffff"];

type Pos = { x: number; y: number };

export default function RichTextEditor({
  value,
  onChange,
  placeholder,
  minHeight = 140,
  compact = false,
  onPasteText,
  onBlur,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  // компактный вариант — для коротких полей (вариант ответа, пункт, заголовок)
  compact?: boolean;
  // многострочная вставка: например, список вариантов ответа из другого теста
  onPasteText?: (text: string) => void;
  onBlur?: (html: string) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const savedRange = useRef<Range | null>(null);
  const pointerDown = useRef(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const [palette, setPalette] = useState<null | "color" | "bg">(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = value || "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ref.current) return;
    if (document.activeElement !== ref.current && ref.current.innerHTML !== (value || "")) {
      ref.current.innerHTML = value || "";
    }
  }, [value]);

  function emit() {
    onChange(ref.current?.innerHTML ?? "");
  }

  function selectionPos() {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return null;
    const rect = range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return null;
    savedRange.current = range.cloneRange();
    // не центрируем панель над словом: она перекрывает выделение.
    const toolbarWidth = 440;
    let x = Math.min(Math.max(rect.left, 8), window.innerWidth - toolbarWidth - 8);
    if (rect.left + toolbarWidth + 12 <= window.innerWidth - 8) {
      x = Math.max(8, rect.left);
    } else {
      x = Math.max(8, Math.min(rect.left - toolbarWidth - 12, window.innerWidth - toolbarWidth - 8));
    }
    // Панель всегда ВЫШЕ выделения с зазором. Если сверху места нет,
    // показываем под выделением, но не поверх него.
    const above = rect.top - 60;
    const y = above >= 8 ? above : Math.min(rect.bottom + 10, window.innerHeight - 110);
    return { x, y };
  }

  useEffect(() => {
    const update = () => {
      // пока пользователь тянет выделение мышью, панель не показываем:
      // она перекрывает текст и мешает видеть, что выделено
      if (pointerDown.current) return;
      const next = selectionPos();
      setPos(next);
      if (!next) setPalette(null);
    };
    const onDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node)) {
        pointerDown.current = true;
        setPos(null);
        setPalette(null);
      }
    };
    const onUp = () => {
      pointerDown.current = false;
      update();
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("mouseup", onUp);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("mouseup", onUp);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, []);

  function restore() {
    const r = savedRange.current;
    if (r) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    ref.current?.focus();
  }

  function exec(cmd: string, val?: string) {
    restore();
    document.execCommand(cmd, false, val);
    emit();
    setPos(selectionPos());
  }

  async function uploadImage(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const media = await api.upload<MediaUpload>("/api/media", form);
      restore();
      document.execCommand("insertImage", false, media.url);
      emit();
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function insertTable() {
    restore();
    document.execCommand(
      "insertHTML",
      false,
      '<table style="border-collapse:collapse;width:100%;margin:8px 0"><tbody><tr><td style="border:1px solid #d1d5db;padding:6px 8px"> </td><td style="border:1px solid #d1d5db;padding:6px 8px"> </td></tr><tr><td style="border:1px solid #d1d5db;padding:6px 8px"> </td><td style="border:1px solid #d1d5db;padding:6px 8px"> </td></tr></tbody></table>',
    );
    emit();
  }

  function addLink() {
    const url = window.prompt("Адрес ссылки", "https://");
    if (!url) return;
    exec("createLink", url);
  }

  const btn = "grid h-8 w-8 place-items-center rounded-md text-ink hover:bg-page";
  const active = "bg-brand-soft text-brand-strong";

  const toolbar = pos
    ? createPortal(
        <div
          className="fixed z-[500] rounded-xl border border-hairline bg-white p-1.5 shadow-2xl"
          style={{ left: pos.x, top: pos.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex flex-wrap items-center gap-0.5">
            <button type="button" className={btn} title="Жирный (Ctrl+B)" onClick={() => exec("bold")}><Bold size={15} /></button>
            <button type="button" className={btn} title="Курсив (Ctrl+I)" onClick={() => exec("italic")}><Italic size={15} /></button>
            <button type="button" className={btn} title="Подчёркнутый (Ctrl+U)" onClick={() => exec("underline")}><Underline size={15} /></button>
            <button type="button" className={btn} title="Зачёркнутый (Ctrl+Shift+X)" onClick={() => exec("strikeThrough")}><Strikethrough size={15} /></button>
            <span className="mx-0.5 h-5 w-px bg-hairline" />
            <button type="button" className={`${btn} ${palette === "color" ? active : ""}`} title="Цвет текста" onClick={() => setPalette(palette === "color" ? null : "color")}><Palette size={15} /></button>
            <button type="button" className={`${btn} ${palette === "bg" ? active : ""}`} title="Выделение цветом" onClick={() => setPalette(palette === "bg" ? null : "bg")}><Highlighter size={15} /></button>
            <button type="button" className={btn} title="Маркированный список" onClick={() => exec("insertUnorderedList")}><List size={15} /></button>
            <button type="button" className={btn} title="Нумерованный список" onClick={() => exec("insertOrderedList")}><ListOrdered size={15} /></button>
            <button type="button" className={btn} title="По левому краю" onClick={() => exec("justifyLeft")}><AlignLeft size={15} /></button>
            <button type="button" className={btn} title="По центру" onClick={() => exec("justifyCenter")}><AlignCenter size={15} /></button>
            <button type="button" className={btn} title="По правому краю" onClick={() => exec("justifyRight")}><AlignRight size={15} /></button>
            <button type="button" className={btn} title="Ссылка" onClick={addLink}><Link2 size={15} /></button>
            <button type="button" className={btn} title="Вставить картинку" onClick={() => fileRef.current?.click()}><ImagePlus size={15} /></button>
            <button type="button" className={btn} title="Вставить таблицу" onClick={insertTable}><Table2 size={15} /></button>
            <button type="button" className={btn} title="Очистить форматирование" onClick={() => { restore(); document.execCommand("removeFormat"); document.execCommand("unlink"); emit(); }}><Eraser size={15} /></button>
          </div>
          {palette && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 border-t border-hairline px-1 pt-1.5">
              {(palette === "color" ? COLORS : HIGHLIGHTS).map((c) => (
                <button
                  key={c}
                  type="button"
                  title={c}
                  className="h-5 w-5 rounded-full border border-black/10"
                  style={{ backgroundColor: c }}
                  onClick={() => { exec(palette === "color" ? "foreColor" : "hiliteColor", c); setPalette(null); }}
                />
              ))}
              <input
                type="color"
                title="Свой цвет"
                className="h-6 w-7 rounded border border-hairline bg-white p-0.5"
                onChange={(e) => { exec(palette === "color" ? "foreColor" : "hiliteColor", e.target.value); setPalette(null); }}
              />
              <span className="text-[11px] text-ink-soft">{palette === "color" ? "цвет текста" : "выделение"}</span>
            </div>
          )}
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="relative">
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadImage(f); }} />
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="none"
        data-placeholder={placeholder || "Текст…"}
        onInput={emit}
        onBlur={() => { emit(); onBlur?.(ref.current?.innerHTML ?? ""); }}
        onPaste={(e) => {
          if (!onPasteText) return;
          const text = e.clipboardData.getData("text/plain");
          if (!text || !/\n/.test(text)) return;
          e.preventDefault();
          onPasteText(text);
        }}
        className={`rich-text w-full rounded-lg border border-hairline bg-white focus:border-brand focus:outline-none [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1 [&_p]:my-2 [&_h2]:my-2 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:my-2 [&_h3]:text-lg [&_h3]:font-semibold [&_a]:text-brand [&_a]:underline [&_img]:max-w-full [&_img]:rounded-lg ${compact ? "px-2 py-1 text-sm leading-6" : "px-3 py-2 text-[15px] leading-7"}`}
        style={{ minHeight }}
      />
      {toolbar}
    </div>
  );
}
