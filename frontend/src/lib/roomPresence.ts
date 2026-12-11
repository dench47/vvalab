// Присутствие в комнате с учётом нескольких вкладок: leave отправляем только когда
// закрыта последняя вкладка этого класса. Иначе одна закрытая вкладка гасит аватар у всех.
export function roomPresence(kind: "teacher" | "student", key: string, onEnter: (client: string) => void, onLeave: (client: string) => void) {
  // id вкладки: живёт, пока открыта страница (переживает перезагрузку внутри сессии)
  const clientKey = `vv-room-client-${kind}-${key}`;
  let client = "";
  try {
    client = window.sessionStorage.getItem(clientKey) || "";
    if (!client) {
      client = Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.sessionStorage.setItem(clientKey, client);
    }
  } catch {
    client = Math.random().toString(36).slice(2);
  }

  const storageKey = `vv-room-${kind}-${key}`;
  const read = () => Number(window.localStorage.getItem(storageKey) || "0");
  const write = (n: number) => {
    try {
      if (n <= 0) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, String(n));
    } catch {
      // приватный режим — не критично
    }
  };

  write(read() + 1);
  onEnter(client);
  const pulse = window.setInterval(() => onEnter(client), 15000);

  let left = false;
  const leave = () => {
    if (left) return;
    left = true;
    window.clearInterval(pulse);
    const rest = read() - 1;
    write(rest);
    if (rest <= 0) onLeave(client);
  };

  window.addEventListener("pagehide", leave);
  return () => {
    window.removeEventListener("pagehide", leave);
    leave();
  };
}
