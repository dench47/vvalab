import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  ExternalLink,
  Link2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  Phone,
  PhoneOff,
  Plus,
  Server,
  Video,
  X,
} from "lucide-react";
import type { ClassSocket } from "../../events";
import { api } from "../../api";

type CallKind = "video" | "audio";
type Phase = "idle" | "choosing" | "settings" | "calling" | "incoming" | "active";

type RtcMessage = {
  role?: string;
  action?: string;
  callId?: string;
  kind?: string;
  sdp?: string;
  candidate?: RTCIceCandidateInit | null;
  reconnect?: boolean;
};

const CALL_KEY = "vvlab-call-id";

const STUN: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function ClassCallPanel({ role, socket, lessonId, zoomUrl }: { role: "teacher" | "student"; socket: ClassSocket | null; lessonId?: number; zoomUrl?: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [kind, setKind] = useState<CallKind>("video");
  const [externalOpen, setExternalOpen] = useState(false);
  const [externalUrl, setExternalUrl] = useState("");
  const [zoomLink, setZoomLink] = useState(zoomUrl || "");
  const [zoomIncoming, setZoomIncoming] = useState<{ url: string; fromRole: string } | null>(null);
  const [zoomBusy, setZoomBusy] = useState(false);
  const zoomCallIdRef = useRef("");

  useEffect(() => { if (zoomUrl) setZoomLink(zoomUrl); }, [zoomUrl]);

  // настройки
  const [cameraOn, setCameraOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [noise, setNoise] = useState(true);
  const [server, setServer] = useState("Сервер 1");
  const [noiseLevel, setNoiseLevel] = useState("Базовое");
  const [bg, setBg] = useState("none");
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [camId, setCamId] = useState("");
  const [micId, setMicId] = useState("");
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState("");
  const [starting, setStarting] = useState(false);

  // звонок
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [remoteOn, setRemoteOn] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [peerLabel, setPeerLabel] = useState("");
  // окно звонка: положение и размер запоминаем в localStorage
  const [geom, setGeom] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [maxed, setMaxed] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const dragRef = useRef<{ mode: "move" | "resize"; startX: number; startY: number; x: number; y: number; w: number; h: number } | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const starterRoleRef = useRef("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const callIdRef = useRef("");
  const kindRef = useRef<CallKind>("video");
  const candidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteSetRef = useRef(false);
  const phaseRef = useRef<Phase>("idle");
  const roleRef = useRef(role);
  phaseRef.current = phase;
  roleRef.current = role;

  function defaultGeom() {
    const w = Math.max(360, Math.round(window.innerWidth / 2));
    const h = Math.max(280, window.innerHeight - 96);
    return { x: Math.max(12, window.innerWidth - w - 12), y: 72, w, h };
  }

  useEffect(() => {
    if (phase === "active" && !geom) {
      let g = defaultGeom();
      try {
        const saved = JSON.parse(localStorage.getItem("vvlab-call-geom") || "null");
        if (saved && saved.w >= 340 && saved.h >= 240) {
          g = {
            x: Math.min(Math.max(0, Number(saved.x) || 0), Math.max(0, window.innerWidth - 320)),
            y: Math.min(Math.max(0, Number(saved.y) || 0), Math.max(0, window.innerHeight - 180)),
            w: Math.min(Number(saved.w), window.innerWidth - 24),
            h: Math.min(Number(saved.h), window.innerHeight - 40),
          };
        }
      } catch {}
      setGeom(g);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    if (geom) localStorage.setItem("vvlab-call-geom", JSON.stringify(geom));
  }, [geom]);

  useEffect(() => {
    if (reconnectTimer.current) {
      window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
    if (phase !== "active") setReconnecting(false);
  }, [phase]);

  function moveGeom(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.mode === "move") {
      setGeom({
        x: Math.min(Math.max(0, d.x + dx), Math.max(0, window.innerWidth - 280)),
        y: Math.min(Math.max(0, d.y + dy), Math.max(0, window.innerHeight - 140)),
        w: d.w,
        h: d.h,
      });
      return;
    }
    const right = d.x + d.w;
    const w = Math.min(window.innerWidth - 24, Math.max(340, d.w - dx));
    const h = Math.min(window.innerHeight - 40, Math.max(240, d.h + dy));
    setGeom({
      x: Math.min(Math.max(0, right - w), Math.max(0, window.innerWidth - w)),
      y: d.y,
      w,
      h,
    });
  }

  useEffect(() => {
    if (phase !== "active" || !remoteOn) return;
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase, remoteOn]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      void remoteVideoRef.current.play().catch(() => {});
    }
  }, [remoteOn, phase]);

  useEffect(() => {
    if (localVideoRef.current && streamRef.current) {
      localVideoRef.current.srcObject = streamRef.current;
      void localVideoRef.current.play().catch(() => {});
    }
  }, [phase, remoteOn, camOff]);

  function sendRtc(payload: Record<string, unknown>) {
    socket?.send({ type: "rtc", callId: callIdRef.current, role, ...payload });
  }

  function stopAnalyser() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }

  function stopLocal() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
  }

  function closePeer() {
    pcRef.current?.close();
    pcRef.current = null;
    remoteStreamRef.current = null;
    remoteSetRef.current = false;
    candidatesRef.current = [];
  }

  function cleanup(end = false) {
    if (end && callIdRef.current) sendRtc({ action: "end" });
    closePeer();
    stopLocal();
    stopAnalyser();
    if (reconnectTimer.current) {
      window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
    setReconnecting(false);
    try { sessionStorage.removeItem(CALL_KEY); } catch {}
    starterRoleRef.current = "";
    callIdRef.current = "";
    setRemoteOn(false);
    setPhase("idle");
    setMuted(false);
    setCamOff(false);
    setElapsed(0);
    setPeerLabel("");
    setStarting(false);
  }

  async function acquire(k: CallKind): Promise<MediaStream> {
    return navigator.mediaDevices.getUserMedia({
      video: k === "video" ? (camId ? { deviceId: { exact: camId } } : true) : false,
      audio: micId ? { deviceId: { exact: micId } } : true,
    });
  }

  async function startPreview() {
    stopAnalyser();
    if (streamRef.current) return;
    try {
      const stream = await acquire("video");
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCams(devices.filter((d) => d.kind === "videoinput"));
      setMics(devices.filter((d) => d.kind === "audioinput"));
      if (!camId) setCamId(devices.find((d) => d.kind === "videoinput")?.deviceId ?? "");
      if (!micId) setMicId(devices.find((d) => d.kind === "audioinput")?.deviceId ?? "");
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (const v of data) sum += v;
        setLevel(Math.min(100, Math.round((sum / data.length) * 2.2)));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
      setErr("");
    } catch {
      setErr("Не удалось получить доступ к камере/микрофону. Разрешите доступ в браузере.");
    }
  }

  function createPeer() {
    const pc = new RTCPeerConnection(STUN);
    pcRef.current = pc;
    remoteSetRef.current = false;
    candidatesRef.current = [];
    const stream = streamRef.current;
    if (stream) for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.onicecandidate = (e) => {
      if (e.candidate) sendRtc({ action: "ice", candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      remoteStreamRef.current = e.streams[0] ?? new MediaStream([e.track]);
      setRemoteOn(true);
      setPhase("active");
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        setReconnecting(false);
        if (reconnectTimer.current) {
          window.clearTimeout(reconnectTimer.current);
          reconnectTimer.current = null;
        }
        return;
      }
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        setReconnecting(true);
        if (!reconnectTimer.current) {
          reconnectTimer.current = window.setTimeout(() => cleanup(true), 25000);
        }
      }
    };
    return pc;
  }

  function resetPeerForRejoin() {
    closePeer();
    createPeer();
    setRemoteOn(false);
    setReconnecting(false);
    if (reconnectTimer.current) {
      window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
  }

  async function applyCandidate(cand: RTCIceCandidateInit) {
    const pc = pcRef.current;
    if (!pc) return;
    if (remoteSetRef.current) {
      await pc.addIceCandidate(cand).catch(() => {});
    } else {
      candidatesRef.current.push(cand);
    }
  }

  async function beginCall() {
    setStarting(true);
    setErr("");
    try {
      if (!streamRef.current) streamRef.current = await acquire(kind);
      stopAnalyser();
      const cid = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      callIdRef.current = cid;
      kindRef.current = kind;
      sessionStorage.setItem(CALL_KEY, cid);
      setPeerLabel(role === "teacher" ? "Ученик" : "Учитель");
      setPhase("calling");
      sendRtc({ action: "invite", kind });
      setStarting(false);
    } catch {
      setErr("Не удалось получить доступ к камере/микрофону. Разрешите доступ в браузере.");
      setStarting(false);
    }
  }

  async function acceptIncoming() {
    setStarting(true);
    setErr("");
    try {
      if (kindRef.current === "video" && !streamRef.current) {
        streamRef.current = await acquire("video");
      } else if (!streamRef.current) {
        streamRef.current = await acquire(kindRef.current);
      }
      stopAnalyser();
      createPeer();
      setPhase("active");
      sendRtc({ action: "accept", kind: kindRef.current });
      setStarting(false);
    } catch {
      setErr("Не удалось получить доступ к камере/микрофону.");
      setStarting(false);
      sendRtc({ action: "decline" });
      cleanup();
    }
  }

  async function makeOffer() {
    const pc = pcRef.current ?? createPeer();
    if (!pc) return;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sendRtc({ action: "offer", sdp: offer.sdp ?? "" });
  }

  async function handleRtc(msg: RtcMessage) {
    const action = String(msg.action ?? "");
    if (!action) return;
    const cid = String(msg.callId ?? "");
    // входящий уже приняли в другом окне/на другом устройстве — закрываем модалку
    if (action === "accept" && cid && cid === callIdRef.current && phaseRef.current === "incoming") {
      cleanup();
      return;
    }
    if (msg.role === roleRef.current) return;

    if (action === "invite") {
      if (msg.reconnect && (phaseRef.current === "idle" || phaseRef.current === "active")) {
        // собеседник перезагрузил страницу и перезванивает — принимаем без модалки
        callIdRef.current = cid;
        sessionStorage.setItem(CALL_KEY, cid);
        starterRoleRef.current = String(msg.role ?? "");
        kindRef.current = msg.kind === "audio" ? "audio" : "video";
        setKind(kindRef.current);
        setPeerLabel(msg.role === "teacher" ? "Учитель" : "Ученик");
        if (phaseRef.current === "active") {
          resetPeerForRejoin();
        } else {
          try {
            streamRef.current = await acquire(kindRef.current);
            createPeer();
            setPhase("active");
          } catch {
            setErr("Не удалось вернуться в звонок — разрешите доступ к камере/микрофону.");
            return;
          }
        }
        sendRtc({ action: "accept", kind: kindRef.current });
        return;
      }
      if (phaseRef.current !== "idle") {
        socket?.send({ type: "rtc", action: "busy", callId: cid, role: roleRef.current });
        return;
      }
      callIdRef.current = cid;
      sessionStorage.setItem(CALL_KEY, cid);
      starterRoleRef.current = String(msg.role ?? "");
      kindRef.current = msg.kind === "audio" ? "audio" : "video";
      setKind(kindRef.current);
      setPeerLabel(msg.role === "teacher" ? "Учитель" : "Ученик");
      setPhase("incoming");
      return;
    }
    if (cid !== callIdRef.current) return;

    switch (action) {
      case "accept": {
        // звонок уже приняли в другом окне/на другом устройстве — не звоним вторым
        if (phaseRef.current === "incoming" && cid === callIdRef.current) {
          cleanup();
          break;
        }
        starterRoleRef.current = roleRef.current;
        if (!pcRef.current) createPeer();
        await makeOffer();
        break;
      }
      case "rejoin": {
        if (phaseRef.current !== "active") break;
        resetPeerForRejoin();
        if (starterRoleRef.current === roleRef.current) await makeOffer();
        break;
      }
      case "offer": {
        setReconnecting(false);
        if (reconnectTimer.current) {
          window.clearTimeout(reconnectTimer.current);
          reconnectTimer.current = null;
        }
        if (!pcRef.current) createPeer();
        const pc = pcRef.current!;
        await pc.setRemoteDescription({ type: "offer", sdp: String(msg.sdp ?? "") });
        remoteSetRef.current = true;
        for (const c of candidatesRef.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendRtc({ action: "answer", sdp: answer.sdp ?? "" });
        break;
      }
      case "answer": {
        setReconnecting(false);
        if (reconnectTimer.current) {
          window.clearTimeout(reconnectTimer.current);
          reconnectTimer.current = null;
        }
        const pc = pcRef.current;
        if (!pc) return;
        await pc.setRemoteDescription({ type: "answer", sdp: String(msg.sdp ?? "") }).catch(() => {});
        remoteSetRef.current = true;
        for (const c of candidatesRef.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
        break;
      }
      case "ice":
        if (msg.candidate) await applyCandidate(msg.candidate);
        break;
      case "decline":
        cleanup();
        break;
      case "busy":
        cleanup();
        break;
      case "end":
        cleanup();
        break;
    }
  }

  async function reconnectCall(kindNow: CallKind) {
    if (phaseRef.current !== "idle") return;
    try {
      streamRef.current = await acquire(kindNow);
      const cid = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      callIdRef.current = cid;
      sessionStorage.setItem(CALL_KEY, cid);
      starterRoleRef.current = roleRef.current;
      createPeer();
      setKind(kindNow);
      setPeerLabel(roleRef.current === "teacher" ? "Ученик" : "Учитель");
      setPhase("active");
      setReconnecting(false);
      sendRtc({ action: "invite", kind: kindNow, reconnect: true });
    } catch {
      setErr("Не удалось вернуться в звонок — разрешите доступ к камере/микрофону.");
      cleanup();
    }
  }

  const handleRef = useRef(handleRtc);
  handleRef.current = handleRtc;
  const rejoinRef = useRef(reconnectCall);
  rejoinRef.current = reconnectCall;

  useEffect(() => {
    if (!socket) return;
    const off = socket.on((type, msg) => {
      if (type === "rtc") {
        void handleRef.current(msg as RtcMessage);
        return;
      }
      if (type === "zoom") {
        const cid = String(msg.callId ?? "");
        const action = String(msg.action ?? "");
        // приглашение уже приняли/отклонили в другом окне — убираем окно у остальных
        if (cid && cid === zoomCallIdRef.current) {
          if (action === "accept") { setZoomIncoming(null); return; }
          if (action === "decline") { setZoomIncoming(null); setErr("Собеседник отклонил звонок Zoom"); return; }
        }
        if (msg.role === role) return;
        if (action === "invite" && msg.url) {
          zoomCallIdRef.current = cid;
          setZoomIncoming({ url: String(msg.url), fromRole: String(msg.role ?? "") });
        }
        return;
      }
      if (type === "call-state" && msg.kind === "zoom") {
        // Zoom-звонок активен в классе: показываем приглашение даже тому,
        // кто подключился/перезагрузил страницу уже после начала звонка
        if (roleRef.current === "student" && msg.url) {
          zoomCallIdRef.current = String(msg.callId ?? "");
          setZoomIncoming({ url: String(msg.url), fromRole: String(msg.starterRole ?? "teacher") });
        }
        return;
      }
      if (type === "call-state" && msg.active && phaseRef.current === "idle") {
        const cid = String(msg.callId ?? "");
        if (!cid) return;
        // возвращаемся только в свой звонок (после перезагрузки страницы)
        try {
          if (sessionStorage.getItem(CALL_KEY) !== cid) return;
        } catch {
          return;
        }
        callIdRef.current = cid;
        starterRoleRef.current = String(msg.starterRole ?? "");
        const k: CallKind = msg.kind === "audio" ? "audio" : "video";
        kindRef.current = k;
        void rejoinRef.current(k);
      }
    });
    // после переподключения/позднего открытия страницы запрашиваем состояние звонка сами
    socket.send({ type: "call-sync" });
    return off;
  }, [socket]);

  useEffect(() => () => {
    closePeer();
    stopLocal();
    stopAnalyser();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase === "settings") void startPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // синхронизация треков при смене камеры/микрофона/выключении
  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    for (const t of stream.getAudioTracks()) t.enabled = !muted;
    for (const t of stream.getVideoTracks()) t.enabled = !camOff;
  }, [muted, camOff]);

  async function startZoomCall() {
    setErr("");
    const blank = window.open("", "_blank");
    let url = zoomLink;
    if (!url && role === "teacher" && lessonId) {
      setZoomBusy(true);
      try {
        const res = await api.post<{ joinUrl: string }>(`/api/courses/lessons/${lessonId}/zoom`, {});
        url = res.joinUrl;
        setZoomLink(url);
      } catch (e) {
        blank?.close();
        setErr(e instanceof Error ? e.message : "Не удалось создать встречу Zoom");
        setZoomBusy(false);
        return;
      } finally {
        setZoomBusy(false);
      }
    }
    if (!url) {
      blank?.close();
      setErr("Ссылка Zoom ещё не создана учителем");
      return;
    }
    const cid = crypto.randomUUID();
    zoomCallIdRef.current = cid;
    socket?.send({ type: "zoom", action: "invite", callId: cid, url });
    if (blank) blank.location.href = url;
    else window.open(url, "_blank", "noopener");
  }

  function answerZoomCall() {
    if (!zoomIncoming) return;
    socket?.send({ type: "zoom", action: "accept", callId: zoomCallIdRef.current, url: zoomIncoming.url });
    window.open(zoomIncoming.url, "_blank", "noopener");
    setZoomIncoming(null);
  }

  function declineZoomCall() {
    socket?.send({ type: "zoom", action: "decline", callId: zoomCallIdRef.current });
    setZoomIncoming(null);
  }


  function hangup() {
    cleanup(true);
  }

  const mmss = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <>
      {(phase === "idle" || phase === "calling") && !zoomIncoming && (
        <div className="mb-3 rounded-card border border-hairline bg-white p-3 text-center">
          {phase === "calling" ? (
            <div className="py-2">
              <span className="mx-auto mb-2 block h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" />
              <p className="text-sm text-ink-soft">Ожидание собеседника…</p>
              <button
                onClick={() => cleanup(true)}
                className="mt-2 rounded-lg border border-hairline bg-page px-3 py-1 text-xs font-semibold text-ink-soft"
              >
                Отмена
              </button>
            </div>
          ) : (
            <>
              <span className="mx-auto mb-2 grid h-10 w-10 place-items-center rounded-full text-brand">
                <Phone size={22} className="rotate-[135deg]" />
              </span>
              <p className="mx-auto max-w-[180px] text-xs leading-snug text-ink-soft">
                {role === "teacher" ? "Позвоните, когда урок начнется" : "Учитель может позвонить вам. Ожидайте звонка."}
              </p>
              {role === "teacher" && (
                <button
                  onClick={() => setPhase("choosing")}
                  className="mt-2 rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-600"
                >
                  Позвонить
                </button>
              )}
              {err && <p className="mt-1.5 text-[11px] text-rose-600">{err}</p>}
            </>
          )}
        </div>
      )}

      {phase === "choosing" && (
        <Modal onClose={() => setPhase("idle")} title="Выберите тип связи">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TypeCard icon={<Video size={22} />} green title="Видеосвязь" sub="Встроенная видеосвязь платформы" onClick={() => { setKind("video"); setPhase("settings"); }} />
            <TypeCard icon={<Mic size={22} />} green title="Аудиосвязь" sub="Встроенная аудиосвязь платформы" onClick={() => { setKind("audio"); setPhase("settings"); }} />
            <TypeCard icon={<MonitorUp size={22} />} title="Сторонняя связь" sub="Zoom — откроется в новой вкладке" onClick={() => { setPhase("idle"); void startZoomCall(); }} />
          </div>
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-[#e8f8fe] px-3 py-2.5 text-[12px] leading-snug text-[#1d9cc9]">
            <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border border-[#7fd2ee] text-[10px] font-bold">i</span>
            Если вы столкнулись с временными проблемами при использовании встроенной связи, вы можете воспользоваться сторонними сервисами, чтобы не срывать урок.
          </div>
        </Modal>
      )}

      {phase === "settings" && (
        <Modal onClose={() => { stopLocal(); stopAnalyser(); setPhase("idle"); }} title="Настройки связи" wide>
          <div className="mb-4 flex items-center gap-3 rounded-xl bg-[#eef9fd] px-4 py-3">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-[#d6f0fb] text-[#1d9cc9]"><Server size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Сервер для связи</span>
              <span className="block text-xs text-ink-soft">Если возникнут проблемы, попробуйте другой сервер</span>
            </span>
            <select value={server} onChange={(e) => setServer(e.target.value)} className="rounded-lg border border-hairline bg-white px-2 py-1.5 text-sm">
              <option>Сервер 1</option>
              <option>Сервер 2</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            {kind === "video" && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">Камера</span>
                  <Toggle on={cameraOn} onChange={() => setCameraOn((v) => !v)} />
                </div>
                <select value={camId} onChange={(e) => setCamId(e.target.value)} className="mb-3 w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm">
                  {cams.length === 0 && <option value="">Камера по умолчанию</option>}
                  {cams.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Камера ${i + 1}`}</option>)}
                </select>
                <div className="relative overflow-hidden rounded-xl bg-page">
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className="aspect-video w-full bg-[#e9edf2] object-cover"
                    style={{
                      transform: "scaleX(-1)",
                      background:
                        bg === "one" ? "linear-gradient(135deg,#c7e7c7,#7fbf7f)" : bg === "two" ? "linear-gradient(135deg,#e7d3b8,#b78b5d)" : undefined,
                    }}
                  />
                  {!cameraOn && (
                    <span className="absolute inset-0 grid place-items-center bg-[#e9edf2] text-ink-soft"><Camera size={28} /></span>
                  )}
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <button onClick={() => setBg("none")} className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${bg === "none" ? "border-brand text-brand" : "border-hairline text-ink-soft"}`}>Без фона</button>
                  <label className="grid h-7 w-8 cursor-pointer place-items-center rounded-lg border border-hairline text-ink-soft">
                    <Plus size={14} />
                    <input type="file" accept="image/*" className="hidden" />
                  </label>
                  <button onClick={() => setBg("one")} className={`h-7 w-10 overflow-hidden rounded-md border ${bg === "one" ? "border-brand" : "border-hairline"}`}>
                    <span className="block h-full w-full bg-[linear-gradient(135deg,#c7e7c7,#7fbf7f)]" />
                  </button>
                  <button onClick={() => setBg("two")} className={`h-7 w-10 overflow-hidden rounded-md border ${bg === "two" ? "border-brand" : "border-hairline"}`}>
                    <span className="block h-full w-full bg-[linear-gradient(135deg,#e7d3b8,#b78b5d)]" />
                  </button>
                </div>
              </div>
            )}

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold">Микрофон</span>
                <Toggle on={micOn} onChange={() => setMicOn((v) => !v)} />
              </div>
              <select value={micId} onChange={(e) => setMicId(e.target.value)} className="mb-2 w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm">
                {mics.length === 0 && <option value="">Микрофон по умолчанию</option>}
                {mics.map((m, i) => <option key={m.deviceId} value={m.deviceId}>{m.label || `Микрофон ${i + 1}`}</option>)}
              </select>
              <div className="mb-3 flex items-center gap-2">
                <Mic size={15} className="text-ink-soft" />
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-page">
                  <span className="block h-full rounded-full bg-[#39b7e6] transition-[width] duration-100" style={{ width: `${micOn ? Math.max(2, level) : 0}%` }} />
                </span>
              </div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-semibold">Шумоподавление</span>
                <Toggle on={noise} onChange={() => setNoise((v) => !v)} />
              </div>
              <select value={noiseLevel} onChange={(e) => setNoiseLevel(e.target.value)} className="w-full rounded-lg border border-hairline bg-white px-3 py-2 text-sm">
                <option>Базовое</option>
                <option>Высокое</option>
              </select>
            </div>
          </div>

          {err && <p className="mt-3 text-xs text-rose-600">{err}</p>}

          <div className="mt-5 grid grid-cols-2 gap-3">
            <button onClick={() => { stopLocal(); stopAnalyser(); setPhase("idle"); }} className="rounded-xl bg-page px-4 py-2.5 text-sm font-semibold text-ink-soft">Отмена</button>
            <button onClick={() => void beginCall()} disabled={starting} className="rounded-xl bg-[#22b7e8] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#1aa4d2] disabled:opacity-50">
              {starting ? "Подключение…" : "Начать звонок"}
            </button>
          </div>
        </Modal>
      )}

      {phase === "incoming" && (
        <Modal onClose={() => { sendRtc({ action: "decline" }); cleanup(); }} title="Входящий звонок">
          <div className="py-2 text-center">
            <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-600">
              {kind === "video" ? <Video size={26} /> : <Phone size={26} />}
            </span>
            <p className="text-base font-semibold">{peerLabel || "Учитель"} звонит вам</p>
            <p className="mt-1 text-sm text-ink-soft">{kind === "video" ? "Видеосвязь" : "Аудиосвязь"} · встроенная связь платформы</p>
          </div>
          {err && <p className="mb-2 text-center text-xs text-rose-600">{err}</p>}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button onClick={() => { sendRtc({ action: "decline" }); cleanup(); }} className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-600">Отклонить</button>
            <button onClick={() => void acceptIncoming()} disabled={starting} className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-600 disabled:opacity-50">
              {starting ? "Подключение…" : "Ответить"}
            </button>
          </div>
        </Modal>
      )}

      {phase === "active" && createPortal(
        <div
          className={`fixed z-[90] flex flex-col overflow-hidden bg-[#0c1420] text-white shadow-2xl ${
            maxed ? "inset-3 rounded-2xl" : "rounded-2xl border border-white/10"
          }`}
          style={
            maxed || !geom
              ? undefined
              : { left: geom.x, top: geom.y, width: geom.w, height: geom.h }
          }
        >
          <div
            className="flex cursor-move touch-none items-center justify-between gap-2 px-4 py-2.5"
            onPointerDown={(e) => {
              if (maxed || !geom) return;
              if ((e.target as HTMLElement).closest("button")) return;
              e.preventDefault();
              dragRef.current = { mode: "move", startX: e.clientX, startY: e.clientY, ...geom };
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={moveGeom}
            onPointerUp={() => { dragRef.current = null; }}
            onPointerCancel={() => { dragRef.current = null; }}
          >
            <span className="min-w-0 truncate text-sm font-semibold">{peerLabel || "Собеседник"}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-white/70">{reconnecting ? "Переподключение…" : remoteOn ? mmss : "Соединение…"}</span>
              <button
                onClick={() => setMaxed((v) => !v)}
                className="grid h-8 w-8 place-items-center rounded-lg text-white/80 hover:bg-white/10"
                title={maxed ? "Свернуть в окно" : "На весь экран"}
              >
                {maxed ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            </div>
          </div>
          <div className="relative flex-1 overflow-hidden bg-black">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={
                swapped
                  ? "absolute bottom-3 right-3 z-10 w-36 cursor-pointer rounded-xl border border-white/20 object-cover shadow-lg"
                  : "absolute inset-0 z-0 h-full w-full object-cover"
              }
              onClick={() => { if (swapped) setSwapped(false); }}
              title={swapped ? "Показать собеседника" : undefined}
            />
            {!remoteOn && (
              <div className="absolute inset-0 grid place-items-center">
                <span className="grid h-24 w-24 animate-pulse place-items-center rounded-full bg-white/10 text-3xl font-bold">
                  {(peerLabel || "С").slice(0, 1)}
                </span>
              </div>
            )}
            {reconnecting && (
              <div className="absolute inset-x-0 top-0 flex items-center justify-center gap-2 bg-amber-500/90 px-3 py-1.5 text-xs font-semibold text-white">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/60 border-t-transparent" />
                Связь прервалась — восстанавливаем…
              </div>
            )}
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`${
                swapped
                  ? "absolute inset-0 z-0 h-full w-full object-cover"
                  : "absolute bottom-3 right-3 z-10 w-36 cursor-pointer rounded-xl border border-white/20 object-cover shadow-lg"
              } ${camOff ? "hidden" : ""}`}
              style={{ transform: "scaleX(-1)" }}
              onClick={() => { if (!swapped) setSwapped(true); }}
              title={!swapped ? "Развернуть моё видео" : undefined}
            />
            {camOff && (
              swapped ? (
                <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/40 text-white/70"><CameraOff size={26} /></div>
              ) : (
                <span onClick={() => setSwapped(true)} className="absolute bottom-3 right-3 z-10 grid h-24 w-36 cursor-pointer place-items-center rounded-xl bg-white/10 text-white/70" title="Развернуть моё видео"><CameraOff size={22} /></span>
              )
            )}
          </div>
          <div className="flex items-center justify-center gap-3 py-3">
            <button onClick={() => setMuted((v) => !v)} className={`grid h-11 w-11 place-items-center rounded-full ${muted ? "bg-rose-500" : "bg-white/15 hover:bg-white/25"}`} title={muted ? "Включить микрофон" : "Выключить микрофон"}>
              {muted ? <MicOff size={19} /> : <Mic size={19} />}
            </button>
            {kind === "video" && (
              <button onClick={() => setCamOff((v) => !v)} className={`grid h-11 w-11 place-items-center rounded-full ${camOff ? "bg-rose-500" : "bg-white/15 hover:bg-white/25"}`} title={camOff ? "Включить камеру" : "Выключить камеру"}>
                {camOff ? <CameraOff size={19} /> : <Camera size={19} />}
              </button>
            )}
            <button onClick={hangup} className="grid h-11 w-14 place-items-center rounded-full bg-rose-500 hover:bg-rose-600" title="Завершить звонок">
              <PhoneOff size={20} />
            </button>
          </div>
          {!maxed && (
            <div
              onPointerDown={(e) => {
                if (!geom) return;
                e.preventDefault();
                dragRef.current = { mode: "resize", startX: e.clientX, startY: e.clientY, ...geom };
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              }}
              onPointerMove={moveGeom}
              onPointerUp={() => { dragRef.current = null; }}
              onPointerCancel={() => { dragRef.current = null; }}
              className="absolute bottom-0 left-0 h-5 w-5 cursor-nesw-resize"
              title="Изменить размер"
            >
              <span className="absolute bottom-1 left-1 h-2 w-2 rounded-sm border-b-2 border-l-2 border-white/40" />
            </div>
          )}
        </div>,
        document.body
      )}

      {externalOpen && (
        <Modal onClose={() => setExternalOpen(false)} title="Сторонняя связь">
          <p className="mb-3 text-sm text-ink-soft">Вставьте ссылку на встречу в Zoom, Яндекс Телемосте или другом сервисе — откроем её в новой вкладке.</p>
          <div className="flex items-center gap-2 rounded-lg border border-hairline px-3 py-2">
            <Link2 size={16} className="text-ink-soft" />
            <input value={externalUrl} onChange={(e) => setExternalUrl(e.target.value)} placeholder="https://…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button onClick={() => setExternalOpen(false)} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-page px-4 py-2.5 text-sm font-semibold text-ink-soft"><ArrowLeft size={15} /> Назад</button>
            <button disabled={!/^https?:\/\//.test(externalUrl)} onClick={() => externalUrl && window.open(externalUrl, "_blank", "noopener")} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#22b7e8] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">Открыть <ExternalLink size={15} /></button>
          </div>
        </Modal>
      )}
      {zoomIncoming && (
        <Modal onClose={declineZoomCall} title="Входящий звонок">
          <div className="py-2 text-center">
            <span className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-sky-50 text-sky-600">
              <MonitorUp size={26} />
            </span>
            <p className="text-base font-semibold">{zoomIncoming.fromRole === "teacher" ? "Учитель" : "Ученик"} приглашает вас в Zoom</p>
            <p className="mt-1 text-sm text-ink-soft">Встреча откроется в новой вкладке</p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button onClick={declineZoomCall} className="rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-600">Отклонить</button>
            <button onClick={answerZoomCall} className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-600">Ответить</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: () => void }) {
  return (
    <button onClick={onChange} className={`relative h-5 w-9 rounded-full transition ${on ? "bg-[#22b7e8]" : "bg-slate-300"}`} aria-pressed={on}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function TypeCard({ icon, title, sub, onClick, green }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; green?: boolean }) {
  return (
    <button onClick={onClick} className="rounded-xl border border-hairline px-3 py-4 text-center hover:border-brand hover:bg-page/40">
      <span className={`mx-auto mb-2 grid h-10 w-10 place-items-center rounded-lg text-white ${green ? "bg-emerald-500" : "bg-[#22b7e8]"}`}>{icon}</span>
      <span className="block text-sm font-semibold">{title}</span>
      <span className="mt-1 block text-[11px] leading-snug text-ink-soft">{sub}</span>
    </button>
  );
}

function Modal({ children, onClose, title, wide }: { children: React.ReactNode; onClose: () => void; title: string; wide?: boolean }) {
  return createPortal(<div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className={`w-full overflow-y-auto rounded-2xl bg-white shadow-2xl ${wide ? "max-w-3xl" : "max-w-2xl"}`} style={{ maxHeight: "92vh" }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <h3 className="text-lg font-bold">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1 text-ink-soft hover:bg-page"><X size={18} /></button>
        </div>
        <div className="px-6 pb-6 pt-1">{children}</div>
      </div>
    </div>, document.body);
}
