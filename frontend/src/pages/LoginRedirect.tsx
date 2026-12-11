// Старый адрес /login больше не отдельная страница: всё идёт через модалку
// «Log in» на витрине. Здесь только переносим параметры на главную.
import { useEffect } from "react";

export default function LoginRedirect() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const el = params.get("el");
    const next = params.get("next");
    if (el) {
      window.location.replace(`/?el=${encodeURIComponent(el)}`);
      return;
    }
    window.location.replace(next ? `/?login=1&next=${encodeURIComponent(next)}` : "/?login=1");
  }, []);
  return null;
}
