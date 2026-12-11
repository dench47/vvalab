import { useEffect, useRef, useState } from "react";
import ZoomMtgEmbedded from "@zoom/meetingsdk/embedded";
import { X } from "lucide-react";
import type { ZoomSDKInfo } from "../../types";

export default function ZoomEmbedded({
  info,
  userName,
  userEmail,
  onClose,
}: {
  info: ZoomSDKInfo;
  userName: string;
  userEmail?: string;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<ReturnType<typeof ZoomMtgEmbedded.createClient> | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const client = ZoomMtgEmbedded.createClient();
    clientRef.current = client;

    (async () => {
      try {
        await client.init({
          zoomAppRoot: rootRef.current!,
          language: "ru-RU",
          patchJsMedia: true,
          leaveOnPageUnload: true,
        });
        if (!alive) return;
        const joinResult: any = await client.join({
          sdkKey: info.sdkKey,
          signature: info.signature,
          meetingNumber: info.meetingNumber,
          password: info.password || "",
          userName,
          userEmail: userEmail || undefined,
          zak: info.zak || undefined,
          error: (e: any) => {
            console.log("ZOOM join error", e);
            setError("Zoom: " + (typeof e === "string" ? e : JSON.stringify(e)).slice(0, 500));
            setLoading(false);
          },
        });
        console.log("ZOOM join result", joinResult);
        if (alive && joinResult && typeof joinResult === "object") {
          setError("Zoom: " + JSON.stringify(joinResult).slice(0, 500));
          setLoading(false);
          return;
        }
        if (alive) setLoading(false);
      } catch (e) {
        if (alive) {
          setLoading(false);
          setError("Zoom: " + (e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e)).slice(0, 500));
        }
      }
    })();
    return () => {
      alive = false;
      client.leaveMeeting().catch(() => {});
      ZoomMtgEmbedded.destroyClient();
      clientRef.current = null;
    };
  }, [info, userName, userEmail]);

  return (
    <div className="fixed inset-0 z-[5000] flex flex-col bg-[#1a1a1e]">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-4 text-white">
        <span className="text-sm font-semibold">Звонок Zoom</span>
        <button
          onClick={onClose}
          className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/10"
          aria-label="Закрыть звонок"
        >
          <X size={20} />
        </button>
      </div>
      <div className="relative min-h-0 flex-1 bg-black">
        {loading && !error && (
          <div className="absolute inset-0 grid place-items-center text-sm text-white/70">
            Подключаемся к Zoom…
          </div>
        )}
        {error && (
          <div className="absolute inset-0 z-10 grid place-items-center p-6 text-center text-sm text-white">
            <div>
              <p className="font-semibold">Не удалось открыть звонок</p>
              <p className="mt-2 max-w-lg text-white/70">{error}</p>
            </div>
          </div>
        )}
        <div ref={rootRef} className="h-full w-full" />
      </div>
    </div>
  );
}
