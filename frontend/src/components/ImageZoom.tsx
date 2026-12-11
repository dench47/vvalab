import { useEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, Maximize2, Minus, Plus, RotateCcw, X } from "lucide-react";

type ZoomTarget = { src: string; alt: string };

function ImageViewer({ target, onClose }: { target: ZoomTarget; onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const areaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(5, Number((z + 0.25).toFixed(2))));
      if (e.key === "-") setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))));
      if (e.key === "0") { setZoom(1); setPan({ x: 0, y: 0 }); }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const zoomBy = (d: number) => setZoom((z) => Math.max(0.5, Math.min(5, Number((z + d).toFixed(2)))));
  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };

  return (
    <div className="fixed inset-0 z-[5000] flex flex-col bg-black/90 text-white" role="dialog" aria-modal="true" aria-label="Просмотр изображения">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-black/40 px-4">
        <div className="min-w-0 truncate pr-4 text-sm font-medium text-white/80">{target.alt || "Просмотр изображения"}</div>
        <div className="flex shrink-0 items-center gap-1">
          <button onClick={() => zoomBy(-0.25)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10" title="Уменьшить">
            <Minus size={18} />
          </button>
          <button onClick={reset} className="min-w-[58px] rounded-lg px-2 py-1.5 text-sm font-semibold tabular-nums hover:bg-white/10" title="Сбросить масштаб">
            {Math.round(zoom * 100)}%
          </button>
          <button onClick={() => zoomBy(0.25)} className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10" title="Увеличить">
            <Plus size={18} />
          </button>
          <button onClick={reset} className="ml-2 grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10" title="Сбросить">
            <RotateCcw size={17} />
          </button>
          <a href={target.src} target="_blank" rel="noreferrer" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-white/10" title="Открыть оригинал">
            <ExternalLink size={17} />
          </a>
          <button onClick={onClose} className="ml-1 grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" title="Закрыть">
            <X size={22} />
          </button>
        </div>
      </div>

      <div
        ref={areaRef}
        className="relative flex-1 overflow-auto overscroll-contain"
        onWheel={(e) => {
          e.preventDefault();
          zoomBy(e.deltaY < 0 ? 0.15 : -0.15);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || zoom <= 1) return;
          setDrag({ x: e.clientX - pan.x, y: e.clientY - pan.y });
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          setPan({ x: e.clientX - drag.x, y: e.clientY - drag.y });
        }}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="flex min-h-full min-w-full items-center justify-center p-6 sm:p-10">
          <img
            src={target.src}
            alt={target.alt}
            draggable={false}
            onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2))}
            onClick={(e) => e.stopPropagation()}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transition: drag ? "none" : "transform 120ms ease-out",
              cursor: zoom > 1 ? (drag ? "grabbing" : "grab") : "zoom-in",
            }}
            className="max-h-[82vh] max-w-[92vw] select-none rounded-lg object-contain shadow-2xl"
          />
        </div>
      </div>

      <div className="flex h-9 shrink-0 items-center justify-center gap-2 text-xs text-white/45">
        <Maximize2 size={12} />
        Колесо мыши — масштаб · двойной клик — увеличить · Esc — закрыть
      </div>
    </div>
  );
}

export default function ImageZoomProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<ZoomTarget | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = e.target as Element | null;
      const img = el?.closest("img") as HTMLImageElement | null;
      if (!img) return;
      if (img.dataset.noZoom === "true") return;
      if (img.closest("a,button")) return;
      if (img.closest(".pointer-canvas")) return;
      const r = img.getBoundingClientRect();
      if (r.width < 60 || r.height < 60) return;
      if (/logo|avatar|mark/i.test(img.className) || /logo|avatar/i.test(img.alt)) return;
      if (!img.currentSrc && !img.src) return;
      e.preventDefault();
      e.stopPropagation();
      setTarget({ src: img.currentSrc || img.src, alt: img.alt || "" });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return (
    <>
      {children}
      {target && <ImageViewer target={target} onClose={() => setTarget(null)} />}
    </>
  );
}
