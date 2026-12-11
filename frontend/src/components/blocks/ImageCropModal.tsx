// Обрезка: всегда режем ИСХОДНОЕ изображение, повторная обрезка открывает
// оригинал с уже выбранной рамкой. Заголовок «Выбрать область», кнопка «Сохранить».
import { useEffect, useRef, useState } from "react";
import { api } from "../../api";

type MediaUpload = { url: string };
type Rect = { x: number; y: number; w: number; h: number };
type Mode = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const MAX_W = 640;
const MAX_H = 440;

export default function ImageCropModal({
  url,
  initialRect,
  onClose,
  onCropped,
}: {
  url: string; // всегда исходное изображение
  initialRect?: Rect | null; // текущая обрезка в координатах исходника
  onClose: () => void;
  onCropped: (url: string, rect: Rect) => void;
}) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [box, setBox] = useState({ w: MAX_W, h: MAX_H });
  const [rect, setRect] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [ratio, setRatio] = useState<number | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const drag = useRef<{ mode: Mode; sx: number; sy: number; rect: Rect } | null>(null);

  useEffect(() => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      const k = Math.min(MAX_W / image.width, MAX_H / image.height, 1);
      const w = Math.round(image.width * k);
      const h = Math.round(image.height * k);
      setBox({ w, h });
      if (initialRect && initialRect.w > 4 && initialRect.h > 4) {
        // показываем уже сохранённую область (координаты исходника → экранные)
        const s = w / image.width;
        setRect({
          x: Math.round(initialRect.x * s),
          y: Math.round(initialRect.y * s),
          w: Math.max(8, Math.round(initialRect.w * s)),
          h: Math.max(8, Math.round(initialRect.h * s)),
        });
      } else {
        setRect({ x: Math.round(w * 0.1), y: Math.round(h * 0.1), w: Math.round(w * 0.8), h: Math.round(h * 0.8) });
      }
      setImg(image);
    };
    image.onerror = () => setError("Не удалось открыть изображение");
    image.src = url;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // живой предпросмотр выбранной области
  useEffect(() => {
    if (!img || rect.w < 4 || rect.h < 4) return;
    const id = window.setTimeout(() => {
      const scale = img.naturalWidth / box.w;
      const c = document.createElement("canvas");
      c.width = 180;
      c.height = Math.max(1, Math.round((180 * rect.h) / rect.w));
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, rect.x * scale, rect.y * scale, rect.w * scale, rect.h * scale, 0, 0, c.width, c.height);
      setPreview(c.toDataURL("image/jpeg", 0.8));
    }, 100);
    return () => window.clearTimeout(id);
  }, [img, rect, box.w]);

  function applyRatio(r: number | null) {
    setRatio(r);
    if (!r) return;
    setRect((prev) => {
      let h = Math.min(Math.round(prev.w / r), box.h - prev.y);
      let w = Math.min(Math.round(h * r), box.w - prev.x);
      h = Math.min(Math.round(w / r), box.h - prev.y);
      return { ...prev, w, h };
    });
  }

  function onDown(e: React.PointerEvent, mode: Mode) {
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, rect };
  }
  function onMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    const r0 = d.rect;
    const MIN = 24;
    if (d.mode === "move") {
      const x = Math.min(Math.max(0, r0.x + dx), box.w - r0.w);
      const y = Math.min(Math.max(0, r0.y + dy), box.h - r0.h);
      setRect({ x, y, w: r0.w, h: r0.h });
      return;
    }
    let { x, y, w, h } = r0;
    if (d.mode.includes("e")) w = Math.min(Math.max(MIN, r0.w + dx), box.w - r0.x);
    if (d.mode.includes("s")) h = Math.min(Math.max(MIN, r0.h + dy), box.h - r0.y);
    if (d.mode.includes("w")) {
      const nw = Math.min(Math.max(MIN, r0.w - dx), r0.x + r0.w);
      x = r0.x + (r0.w - nw);
      w = nw;
    }
    if (d.mode.includes("n")) {
      const nh = Math.min(Math.max(MIN, r0.h - dy), r0.y + r0.h);
      y = r0.y + (r0.h - nh);
      h = nh;
    }
    if (ratio) {
      h = Math.min(Math.round(w / ratio), box.h - y);
      w = Math.min(Math.round(h * ratio), box.w - x);
    }
    setRect({ x, y, w, h });
  }
  function onUp() {
    drag.current = null;
  }

  async function save() {
    if (!img) return;
    setBusy(true);
    setError("");
    try {
      const scale = img.naturalWidth / box.w;
      const natural: Rect = {
        x: Math.round(rect.x * scale),
        y: Math.round(rect.y * scale),
        w: Math.round(rect.w * scale),
        h: Math.round(rect.h * scale),
      };
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, natural.w);
      canvas.height = Math.max(1, natural.h);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas недоступен");
      ctx.drawImage(img, natural.x, natural.y, natural.w, natural.h, 0, 0, natural.w, natural.h);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("не удалось обрезать");
      const form = new FormData();
      form.append("file", new File([blob], "crop.png", { type: "image/png" }));
      const m = await api.upload<MediaUpload>("/api/media", form);
      onCropped(m.url, natural);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "не удалось обрезать");
    } finally {
      setBusy(false);
    }
  }

  const handle = (mode: Mode, cls: string) => (
    <span
      onPointerDown={(e) => onDown(e, mode)}
      className={`absolute z-10 border border-[#22b7e8] bg-white ${cls}`}
      style={{ width: 12, height: 12, borderRadius: 3 }}
    />
  );

  return (
    <div className="fixed inset-0 z-[400] grid place-items-center bg-black/10 px-4">
      <div className="w-full max-w-[940px] overflow-hidden rounded-[18px] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
          <p className="text-lg font-black">Выбрать область</p>
          <button onClick={onClose} className="rounded-full p-1.5 text-ink-soft hover:bg-page" title="Закрыть">
            ✕
          </button>
        </div>

        <div className="flex flex-wrap gap-6 px-5 py-4">
          <div
            className="relative select-none"
            style={{ width: box.w, height: box.h }}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={onUp}
          >
            <span
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(45deg, #d7d9e3 25%, transparent 25%, transparent 75%, #d7d9e3 75%), linear-gradient(45deg, #d7d9e3 25%, transparent 25%, transparent 75%, #d7d9e3 75%)",
                backgroundSize: "16px 16px",
                backgroundPosition: "0 0, 8px 8px",
              }}
            />
            {img && <img src={url} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />}
            <div
              className="absolute cursor-move border-2 border-[#22b7e8]"
              style={{
                left: rect.x,
                top: rect.y,
                width: rect.w,
                height: rect.h,
              }}
              onPointerDown={(e) => onDown(e, "move")}
            >
              <span className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                {Array.from({ length: 9 }).map((_, i) => (
                  <span key={i} className="border border-[#22b7e8]/30" />
                ))}
              </span>
              {handle("nw", "-left-1.5 -top-1.5 cursor-nwse-resize")}
              {handle("ne", "-right-1.5 -top-1.5 cursor-nesw-resize")}
              {handle("sw", "-left-1.5 -bottom-1.5 cursor-nesw-resize")}
              {handle("se", "-right-1.5 -bottom-1.5 cursor-nwse-resize")}
              {handle("n", "left-1/2 -top-1.5 -translate-x-1/2 cursor-ns-resize")}
              {handle("s", "left-1/2 -bottom-1.5 -translate-x-1/2 cursor-ns-resize")}
              {handle("w", "top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize")}
              {handle("e", "top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize")}
            </div>
          </div>

          <div className="w-[210px] shrink-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Результат</p>
            <div className="mt-2 overflow-hidden rounded-[10px] border border-hairline bg-page">
              {preview ? <img src={preview} alt="" className="block w-full" /> : <div className="h-[120px]" />}
            </div>
            <p className="mt-2 text-xs text-ink-soft">
              Размер: {Math.round(rect.w * ((img?.naturalWidth ?? 1) / Math.max(1, box.w)))}×
              {Math.round(rect.h * ((img?.naturalHeight ?? 1) / Math.max(1, box.h)))}
            </p>
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-soft">Соотношение</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[
                { label: "Свободно", v: null },
                { label: "1:1", v: 1 },
                { label: "4:3", v: 4 / 3 },
                { label: "3:2", v: 3 / 2 },
                { label: "16:9", v: 16 / 9 },
                { label: "3:4", v: 3 / 4 },
              ].map((r) => (
                <button
                  key={r.label}
                  onClick={() => applyRatio(r.v)}
                  className={`rounded-[8px] px-2.5 py-1 text-xs font-semibold ${
                    ratio === r.v ? "bg-brand text-white" : "bg-page text-ink-soft hover:text-ink"
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && <p className="mx-5 mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}

        <div className="flex items-center justify-end gap-3 border-t border-hairline px-5 py-3">
          <button onClick={onClose} className="rounded-[10px] bg-page px-5 py-2 text-sm font-bold text-ink hover:bg-hairline">
            Отмена
          </button>
          <button
            onClick={save}
            disabled={busy || !img}
            className="rounded-[10px] bg-[#57d2f7] px-5 py-2 text-sm font-bold text-white hover:bg-[#22b7e8] disabled:opacity-50"
          >
            {busy ? "Сохраняем…" : "Сохранить"}
          </button>
        </div>
      </div>
    </div>
  );
}
