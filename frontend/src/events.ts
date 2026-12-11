// Подписки на серверные события (SSE): мгновенные бейджи и сообщения.
// EventSource сам переподключается; onEvent дергается на каждое событие.
export function subscribeTeacher(onEvent: (kind: string, data: unknown) => void): () => void {
  return subscribeTopic("/api/events", ["message", "applications", "review", "homework"], onEvent);
}

export function subscribeStudent(
  token: string,
  onEvent: (kind: string, data: unknown) => void,
): () => void {
  return subscribeTopic(`/api/s/${token}/events`, ["message", "graded", "homework"], onEvent);
}

export function subscribeClass(
  path: string,
  onEvent: (kind: string, data: unknown) => void,
): () => void {
  return subscribeTopic(path, ["pointer", "presence", "comment", "students", "pin"], onEvent);
}

export type ClassHandler = (type: string, data: Record<string, unknown>) => void;

export type ClassSocket = {
  send: (payload: unknown) => boolean;
  close: () => void;
  // дополнительные подписчики (звонки и т.п.), не мешая основному обработчику страницы
  on: (fn: ClassHandler) => () => void;
};

// WebSocket комнаты: тот же origin, cookie сессии/токен ученика в пути.
export function connectClass(
  path: string,
  onEvent: (type: string, data: Record<string, unknown>) => void,
): ClassSocket {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const extra = new Set<ClassHandler>();
  let ws: WebSocket | null = null;
  let stop = false;
  let retry: number | null = null;

  const open = () => {
    ws = new WebSocket(`${proto}//${window.location.host}${path}`);
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(String(e.data)) as Record<string, unknown>;
        if (typeof msg.type === "string") {
          onEvent(msg.type, msg);
          for (const fn of extra) fn(msg.type, msg);
        }
      } catch {
        // чужой/битый кадр не должен ломать комнату
      }
    };
    ws.onclose = () => {
      ws = null;
      if (!stop) retry = window.setTimeout(open, 2000);
    };
  };
  open();

  return {
    send(payload) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return true;
      }
      return false;
    },
    on(fn) {
      extra.add(fn);
      return () => extra.delete(fn);
    },
    close() {
      stop = true;
      if (retry) window.clearTimeout(retry);
      ws?.close();
      ws = null;
    },
  };
}

function subscribeTopic(
  url: string,
  kinds: string[],
  onEvent: (kind: string, data: unknown) => void,
): () => void {
  const es = new EventSource(url);
  for (const kind of kinds) {
    es.addEventListener(kind, (e) => {
      try {
        onEvent(kind, JSON.parse((e as MessageEvent).data));
      } catch {
        onEvent(kind, null);
      }
    });
  }
  return () => es.close();
}
