// Рисовалка поверх изображения: карандаш, стрелка, прямоугольник, текст, ластик, удалить всё.
import { useContext, useEffect, useRef, useState } from "react";
import { ANNOTATION_EVENT, sendAnnotation } from "../../lib/annotationSync";
import { ChevronDown, Eraser, Pencil, Redo2, Square, Trash2, Type, Undo2 } from "lucide-react";

type Tool = "pencil" | "arrow" | "rect" | "text" | "eraser";

type Stroke =
  | { kind: "pencil"; color: string; width: number; points: { x: number; y: number }[] }
  | { kind: "arrow"; color: string; width: number; from: { x: number; y: number }; to: { x: number; y: number } }
  | { kind: "rect"; color: string; width: number; from: { x: number; y: number }; to: { x: number; y: number } }
  | { kind: "text"; color: string; width: number; at: { x: number; y: number }; text: string };

const COLORS = ["#111827", "#ef4444", "#22b7e8", "#22c55e", "#f59e0b"];

export default function ImageAnnotator({ src, alt, className }: { src: string; alt?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  // режим рисования: включается карандашом или выбором инструмента
  const [active, setActive] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(3);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redo, setRedo] = useState<Stroke[]>([]);
  const [current, setCurrent] = useState<Stroke | null>(null);
  // актуальный штрих в ref: события указателя не должны ждать перерисовки
  const currentRef = useRef<Stroke | null>(null);
  // ластик ведёт стирание, пока зажат указатель
  const erasingRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const remoteRef = useRef(false);

  useEffect(() => {
    const onAnnotation = (event: Event) => {
      const detail = (event as CustomEvent<{ src?: string; strokes?: Stroke[] }>).detail;
      if (!detail || detail.src !== src || !Array.isArray(detail.strokes)) return;
      remoteRef.current = true;
      setStrokes(detail.strokes);
      setRedo([]);
    };
    window.addEventListener(ANNOTATION_EVENT, onAnnotation);
    return () => window.removeEventListener(ANNOTATION_EVENT, onAnnotation);
  }, [src]);

  const firstStrokes = useRef(true);
  useEffect(() => {
    if (firstStrokes.current) {
      firstStrokes.current = false;
      return;
    }
    if (remoteRef.current) {
      remoteRef.current = false;
      return;
    }
    sendAnnotation({ type: "annotation", src, strokes });
  }, [src, strokes]);

  // закрываем меню инструментов по клику вне его
  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown, true);
    return () => document.removeEventListener("pointerdown", onDocDown, true);
  }, [open]);

  // размеры канвы под картинку
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width));
      canvas.height = Math.max(1, Math.round(rect.height));
      redraw();
    };
    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(wrap);
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  function redraw(extra?: Stroke | null) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const all = extra ? [...strokes, extra] : strokes;
    for (const s of all) paint(ctx, s, canvas.width, canvas.height);
  }

  // Координаты храним в долях картинки (0..1), а не в пикселях: у учителя и
  // ученика картинка разного размера, иначе подчёркивания «уезжали».
  function paint(ctx: CanvasRenderingContext2D, s: Stroke, w: number, h: number) {
    const k = Math.max(0.5, w / 900);
    const X = (p: { x: number; y: number }) => ({ x: p.x * w, y: p.y * h });
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = Math.max(1, s.width * k);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (s.kind === "pencil") {
      ctx.beginPath();
      s.points.forEach((pt, i) => { const q = X(pt); if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y); });
      ctx.stroke();
    } else if (s.kind === "arrow") {
      const from = X(s.from), to = X(s.to);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.5) return;
      const head = Math.max(9 * k, s.width * k * 4.2);
      const half = Math.max(4 * k, s.width * k * 1.5);
      const angle = Math.atan2(dy, dx);
      const shaftEnd = { x: to.x - Math.cos(angle) * head * 0.85, y: to.y - Math.sin(angle) * head * 0.85 };
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(shaftEnd.x, shaftEnd.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x - head * Math.cos(angle) + half * Math.sin(angle), to.y - head * Math.sin(angle) - half * Math.cos(angle));
      ctx.lineTo(to.x - head * Math.cos(angle) - half * Math.sin(angle), to.y - head * Math.sin(angle) + half * Math.cos(angle));
      ctx.closePath();
      ctx.fill();
    } else if (s.kind === "rect") {
      const from = X(s.from), to = X(s.to);
      ctx.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
    } else if (s.kind === "text") {
      const at = X(s.at);
      ctx.font = `${Math.max(10, (12 + s.width * 3) * k)}px Commissioner, sans-serif`;
      ctx.fillText(s.text, at.x, at.y);
    }
  }

  function pos(e: React.PointerEvent) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / Math.max(1, rect.width), y: (e.clientY - rect.top) / Math.max(1, rect.height) };
  }

  // расстояние от точки до отрезка — для ластика
  function distToSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  // стираем все штрихи, попавшие под точку
  function eraseAt(pt: { x: number; y: number }) {
    const threshold = 0.022;
    const wide = (s: Stroke) => threshold + (s.width || 1) / 900 / 2;
    setStrokes((prev) => {
      const left = prev.filter((s) => {
        if (s.kind === "pencil") {
          for (let i = 0; i < s.points.length; i++) {
            const a = s.points[i];
            const b = s.points[i + 1] ?? a;
            if (distToSegment(pt, a, b) <= wide(s)) return false;
          }
          return true;
        }
        if (s.kind === "arrow") {
          return !(distToSegment(pt, s.from, s.to) <= wide(s) * 2);
        }
        if (s.kind === "rect") {
          const x1 = Math.min(s.from.x, s.to.x);
          const x2 = Math.max(s.from.x, s.to.x);
          const y1 = Math.min(s.from.y, s.to.y);
          const y2 = Math.max(s.from.y, s.to.y);
          const inside =
            pt.x >= x1 - threshold &&
            pt.x <= x2 + threshold &&
            pt.y >= y1 - threshold &&
            pt.y <= y2 + threshold;
          return !inside;
        }
        // текст
        return Math.hypot(pt.x - s.at.x, pt.y - s.at.y) > threshold * 3;
      });
      if (left.length !== prev.length) setRedo([]);
      return left;
    });
  }

  function onDown(e: React.PointerEvent) {
    if (!active) return;
    const pt = pos(e);
    if (tool === "eraser") {
      // ластик: стираем штрихи под курсором (и продолжаем при движении)
      erasingRef.current = true;
      eraseAt(pt);
      setDrawing(true);
      return;
    }
    if (tool === "text") {
      const text = window.prompt("Текст");
      if (text) {
        setStrokes((prev) => [...prev, { kind: "text", color, width, at: pt, text }]);
        setRedo([]);
      }
      return;
    }
    setDrawing(true);
    let stroke: Stroke | null = null;
    if (tool === "pencil") stroke = { kind: "pencil", color, width, points: [pt] };
    if (tool === "arrow") stroke = { kind: "arrow", color, width, from: pt, to: pt };
    if (tool === "rect") stroke = { kind: "rect", color, width, from: pt, to: pt };
    currentRef.current = stroke;
    setCurrent(stroke);
  }

  function onMove(e: React.PointerEvent) {
    if (tool === "eraser") {
      if (erasingRef.current) eraseAt(pos(e));
      return;
    }
    const cur = currentRef.current;
    if (!drawing || !cur) return;
    const pt = pos(e);
    const next: Stroke =
      cur.kind === "pencil"
        ? { ...cur, points: [...cur.points, pt] }
        : cur.kind === "arrow"
          ? { ...cur, to: pt }
          : cur.kind === "rect"
            ? { ...cur, to: pt }
            : cur;
    currentRef.current = next;
    setCurrent(next);
    redraw(next);
  }

  function onUp() {
    erasingRef.current = false;
    if (!drawing) return;
    setDrawing(false);
    const cur = currentRef.current;
    if (cur) {
      setStrokes((prev) => [...prev, cur]);
      setRedo([]);
    }
    currentRef.current = null;
    setCurrent(null);
  }

  useEffect(() => {
    redraw(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes, current]);

  const item = (icon: React.ReactNode, label: string, active: boolean, onClick: () => void, danger = false) => (
    <button
      onClick={() => {
        onClick();
        setActive(true);
        setOpen(false);
      }}
      className={`flex w-full items-center gap-3 rounded-[6px] px-2 py-2 text-left text-[15px] hover:bg-[#f3f5f9] ${
        active ? "bg-[#e8f6fd]" : ""
      } ${danger ? "text-red-600" : "text-ink"}`}
    >
      <span className="grid h-5 w-5 place-items-center text-ink-soft">{icon}</span>
      {label}
    </button>
  );

  return (
    <div ref={wrapRef} className="group/img relative inline-block w-full">
      <img loading="lazy" decoding="async" src={src} alt={alt ?? ""} className={className ?? "w-full rounded-lg"} draggable={false} />
      <canvas
        ref={canvasRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
        className={`absolute inset-0 h-full w-full ${active ? "cursor-crosshair" : "pointer-events-none"}`}
      />

   {/* ручка рисования + отмена */}
      <div className="absolute bottom-2 left-2 flex items-center gap-1 opacity-0 transition group-hover/img:opacity-100">
        <div className="flex items-center overflow-hidden rounded-[10px] bg-white shadow-md ring-1 ring-black/5">
          <button
            onClick={() => {
              setActive((v) => !v);
              setOpen(true);
            }}
            className={`grid h-9 w-10 place-items-center hover:bg-[#f3f5f9] ${active ? "text-[#22b7e8]" : "text-ink"}`}
            title="Рисовать на изображении"
          >
            <Pencil size={16} />
          </button>
          <span className="h-5 w-px bg-hairline" />
          <button onClick={() => setOpen((v) => !v)} className="grid h-9 w-6 place-items-center text-ink-soft hover:bg-[#f3f5f9]">
            <ChevronDown size={14} />
          </button>
        </div>
        <button
          onClick={() => {
            setStrokes((prev) => prev.slice(0, -1));
            setRedo((prev) => prev);
          }}
          className="grid h-9 w-10 place-items-center rounded-[10px] bg-white text-ink-soft shadow-md ring-1 ring-black/5 hover:text-ink"
          title="Отменить штрих"
        >
          <Undo2 size={16} />
        </button>
      </div>

      {open && (
        <>
          <div ref={menuRef} className="absolute bottom-12 left-2 z-40 w-[260px] rounded-[10px] border border-hairline bg-white p-2 shadow-2xl">
            {/* цвет и толщина */}
            <div className="flex items-center gap-3 border-b border-hairline px-1 pb-2">
              <label className="relative grid h-7 w-7 place-items-center rounded-full border border-hairline" style={{ background: color }}>
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
              <ChevronDown size={14} className="text-ink-soft" />
              <input
                type="range"
                min={1}
                max={10}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="h-1 flex-1 accent-[#111827]"
              />
            </div>
            {item(<Pencil size={16} />, "Карандаш", tool === "pencil", () => setTool("pencil"))}
            {item(<span className="-rotate-45 text-[15px]">↗</span>, "Стрелка", tool === "arrow", () => setTool("arrow"))}
            {item(<Square size={16} />, "Прямоугольник", tool === "rect", () => setTool("rect"))}
            {item(<Type size={16} />, "Текст", tool === "text", () => setTool("text"))}
            <div className="my-1 border-t border-hairline" />
            {item(<Eraser size={16} />, "Ластик", tool === "eraser", () => setTool("eraser"))}
            {item(<Trash2 size={16} />, "Удалить все", false, () => {
              setStrokes([]);
              setRedo([]);
            }, true)}
            <div className="mt-1 flex gap-1 border-t border-hairline pt-2">
              <button
                onClick={() => {
                  setStrokes((prev) => {
                    if (!prev.length) return prev;
                    const last = prev[prev.length - 1];
                    setRedo((r) => [...r, last]);
                    return prev.slice(0, -1);
                  });
                }}
                className="flex flex-1 items-center justify-center gap-1 rounded-[6px] py-1.5 text-[13px] font-semibold text-ink-soft hover:bg-[#f3f5f9]"
                title="Отменить"
              >
                <Undo2 size={14} /> Отменить
              </button>
              <button
                onClick={() => {
                  setRedo((prev) => {
                    if (!prev.length) return prev;
                    const last = prev[prev.length - 1];
                    setStrokes((s) => [...s, last]);
                    return prev.slice(0, -1);
                  });
                }}
                className="flex flex-1 items-center justify-center gap-1 rounded-[6px] py-1.5 text-[13px] font-semibold text-ink-soft hover:bg-[#f3f5f9]"
                title="Повторить"
              >
                <Redo2 size={14} /> Вернуть
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
