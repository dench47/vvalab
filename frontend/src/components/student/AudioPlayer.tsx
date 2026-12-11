// Аудио-упражнение: плеер с временем, скоростью, дорожкой, скриптом и глазом «ученик видит скрипт».
import { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Pause, Play, Settings, Volume2, VolumeX, X } from "lucide-react";
import Html from "../Html";
import { api } from "../../api";
import type { AudioClip, Block } from "../../types";

function mmss(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Три синие черточки — значок скрипта. */
function ScriptIcon({ color = "#22b7e8" }: { color?: string }) {
  return (
    <span className="flex flex-col gap-[3px]">
      {[14, 14, 14].map((w, i) => (
        <span key={i} className="h-[3px] rounded-full" style={{ width: w, background: color }} />
      ))}
    </span>
  );
}

function Clip({ clip, block, teacher }: { clip: AudioClip; block: Block; teacher: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [showScript, setShowScript] = useState(Boolean(clip.showScript));
  const [saving, setSaving] = useState(false);

  const hasScript = Boolean(String(clip.script || "").trim());

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const onDur = () => setDuration(a.duration || 0);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnd = () => setPlaying(false);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onDur);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("ended", onEnd);
    if (a.readyState >= 1) onDur();
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onDur);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("ended", onEnd);
    };
  }, [clip.url]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  function toggle() {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  }

  function seekToRatio(ratio: number) {
    const a = audioRef.current;
    if (!a || !duration) return;
    a.currentTime = Math.min(duration, Math.max(0, ratio * duration));
    setTime(a.currentTime);
  }

  function seekFromEvent(e: React.PointerEvent<HTMLDivElement>) {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    seekToRatio((e.clientX - rect.left) / Math.max(1, rect.width));
  }

  function toggleMute() {
    const a = audioRef.current;
    if (!a) return;
    a.muted = !a.muted;
    setMuted(a.muted);
  }

  // учитель решает, видит ли ученик скрипт (сохраняем в блоке)
  async function toggleStudentScript() {
    if (!teacher || !block) return;
    const next = !showScript;
    setShowScript(next);
    const payload = block.payload as { heading?: string; clips?: AudioClip[] };
    const clips = (payload.clips ?? []).map((c) => (c.url === clip.url ? { ...c, showScript: next } : c));
    setSaving(true);
    try {
      await api.patch(`/api/blocks/${block.id}`, { payload: { ...payload, clips } });
    } catch {
      setShowScript(!next);
    } finally {
      setSaving(false);
    }
  }

  const percent = duration > 0 ? (time / duration) * 100 : 0;

  return (
    <div className="relative mb-3 rounded-[12px] border border-hairline bg-white px-4 pb-4 pt-3">
      <audio ref={audioRef} src={clip.url} preload="metadata" />
      {clip.title && <p className="mb-2 text-sm font-semibold">{clip.title}</p>}

      {/* время и настройки скорости */}
      <div className="absolute right-3 top-3 flex items-center gap-3 text-[13px] tabular-nums text-[#9aa3b5]">
        <span>
          {mmss(time)} / {mmss(duration)}
        </span>
        <div className="relative">
          <button
            onClick={() => setSpeedOpen((v) => !v)}
            className="text-[#9aa3b5] hover:text-ink"
            title="Скорость и настройки"
          >
            <Settings size={17} />
          </button>
          {speedOpen && (
            <>
              <span className="fixed inset-0 z-20" onClick={() => setSpeedOpen(false)} />
              <div className="absolute right-0 top-6 z-30 w-[120px] rounded-[8px] border border-hairline bg-white p-1 text-[13px] shadow-lg">
                {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <button
                    key={r}
                    onClick={() => {
                      setRate(r);
                      setSpeedOpen(false);
                    }}
                    className={`block w-full rounded-[6px] px-2 py-1 text-left hover:bg-[#f3f5f9] ${rate === r ? "font-semibold" : ""}`}
                  >
                    {r}×
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* плеер */}
      <div className="mt-5 flex items-center gap-3">
        <button onClick={toggle} className="shrink-0 text-[#22b7e8] hover:text-[#199cc7]" title={playing ? "Пауза" : "Слушать"}>
          {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
        </button>
        <button onClick={toggleMute} className="shrink-0 text-[#9aa3b5] hover:text-ink" title={muted ? "Включить звук" : "Выключить звук"}>
          {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
        <div
          ref={trackRef}
          onPointerDown={(e) => {
            seekFromEvent(e);
            const move = (ev: PointerEvent) => {
              const el = trackRef.current;
              if (!el) return;
              const rect = el.getBoundingClientRect();
              seekToRatio((ev.clientX - rect.left) / Math.max(1, rect.width));
            };
            const up = () => {
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          }}
          className="relative h-[6px] flex-1 cursor-pointer rounded-full bg-[#e8e9ef]"
        >
          <span className="absolute inset-y-0 left-0 rounded-full bg-[#9aa3b5]" style={{ width: `${percent}%` }} />
          <span
            className="absolute top-1/2 h-[12px] w-[12px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow ring-1 ring-black/10"
            style={{ left: `${percent}%` }}
          />
        </div>
        {hasScript && (
          <button
            onClick={() => setScriptOpen((v) => !v)}
            className="grid h-6 w-6 shrink-0 place-items-center text-[#22b7e8] hover:opacity-80"
            title={scriptOpen ? "Свернуть скрипт" : "Показать скрипт"}
          >
            {scriptOpen ? <X size={18} className="text-[#9aa3b5]" /> : <ScriptIcon />}
          </button>
        )}
      </div>

      {scriptOpen && hasScript && (
        <div className="mt-3 border-t border-hairline pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-semibold text-[#9aa3b5]">Скрипт</span>
            {teacher && (
              <span className="group/eye relative">
                <button
                  onClick={() => void toggleStudentScript()}
                  disabled={saving}
                  className={`${showScript ? "text-[#22b7e8]" : "text-[#c3c9d4]"} hover:text-[#22b7e8]`}
                >
                  {showScript ? <Eye size={20} /> : <EyeOff size={20} />}
                </button>
                <span className="pointer-events-none absolute left-1/2 top-6 z-30 w-max -translate-x-1/2 whitespace-nowrap rounded-[6px] bg-[#4b5060] px-2.5 py-1.5 text-[12px] font-medium text-white opacity-0 shadow-lg transition group-hover/eye:opacity-100">
                  {showScript ? "Ученик видит скрипт" : "Ученик не видит скрипт"}
                </span>
              </span>
            )}
          </div>
          <div className="mt-2 whitespace-pre-wrap text-[15px] leading-7">{String(clip.script || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>\s*<p[^>]*>/gi, "\n\n").replace(/<\/p>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").trim()}</div>
        </div>
      )}
    </div>
  );
}

export default function AudioBlock({ p, block, teacher, taskNumber }: { p: { heading: string; clips: AudioClip[] }; block: Block; teacher: boolean; taskNumber?: string | number }) {
  const heading = taskNumber !== undefined && p.heading ? p.heading.replace(/^\s*\d+[.)]\s*/, "") : p.heading;
  return (
    <div>
      {heading && (
        <p className="mb-2 font-semibold">
          {taskNumber !== undefined && <span className="mr-2 rounded bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{taskNumber}</span>}
          {heading}
        </p>
      )}
      {(p.clips ?? []).map((c, i) => (
        <Clip key={i} clip={c} block={block} teacher={teacher} />
      ))}
    </div>
  );
}
