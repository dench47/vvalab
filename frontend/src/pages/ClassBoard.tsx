// Отдельная доска комнаты: свободное рисование мышью/пальцем.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Eraser, Pencil } from "lucide-react";
import { connectClass, type ClassSocket } from "../events";

export default function ClassBoard({ role }: { role: "teacher" | "student" }) {
  const { token, id } = useParams();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const socket = useRef<ClassSocket | null>(null);
  const [color, setColor] = useState("#12384a");
  const [width, setWidth] = useState(3);

  useEffect(() => {
    const path = role === "teacher" ? `/api/classes/${id}/ws` : `/api/s/${token}/classes/${id}/ws`;
    socket.current = connectClass(path, (type, msg) => {
      if (type !== "board") return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      if (msg.action === "clear") {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      if (typeof msg.x !== "number" || typeof msg.y !== "number") return;
      if (msg.action === "start") {
        ctx.beginPath();
        ctx.moveTo(msg.x, msg.y);
      } else if (msg.action === "move") {
        ctx.strokeStyle = typeof msg.color === "string" ? msg.color : "#12384a";
        ctx.lineWidth = typeof msg.width === "number" ? msg.width : 3;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.lineTo(msg.x, msg.y);
        ctx.stroke();
      }
    });
    return () => socket.current?.close();
  }, [id, role, token]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const data = canvas.toDataURL();
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, rect.width, rect.height);
      img.src = data;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    socket.current?.send({ type: "board", action: "start", x: p.x, y: p.y });
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    socket.current?.send({ type: "board", action: "move", x: p.x, y: p.y, color, width });
  }

  function clear() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    socket.current?.send({ type: "board", action: "clear" });
  }

  const back = role === "teacher" ? `/t/classes/${id}/room` : `/s/${token}/classes/${id}/room`;

  return (
    <div className="min-h-screen bg-page">
      <header className="border-b border-hairline bg-white">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center gap-3 px-4 py-3">
          <Link to={back} className="rounded-full p-1.5 text-ink-soft hover:bg-page"><ArrowLeft size={18} /></Link>
          <h1 className="flex-1 font-bold">Доска класса</h1>
          <div className="flex items-center gap-1.5">
            {["#12384a", "#1d4ed8", "#dc2626", "#16a34a"].map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full border-2 ${color === c ? "border-ink" : "border-white"}`}
                style={{ background: c }}
                title={c}
              />
            ))}
            <span className="mx-1 inline-flex items-center gap-1 text-sm text-ink-soft">
              <Pencil size={14} />
              <input
                type="range"
                min={1}
                max={10}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-20"
              />
            </span>
            <button onClick={clear} className="inline-flex items-center gap-1 rounded-full border border-hairline px-3 py-1.5 text-sm font-semibold">
              <Eraser size={14} /> Очистить
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1100px] p-4">
        <canvas
          ref={canvasRef}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={() => { drawing.current = false; }}
          onPointerCancel={() => { drawing.current = false; }}
          className="h-[calc(100vh-170px)] w-full touch-none rounded-card border border-hairline bg-white"
        />
      </main>
    </div>
  );
}
