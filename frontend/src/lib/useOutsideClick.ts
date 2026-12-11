// Закрытие меню кликом по свободному месту: вешаем на контейнер меню
// (кнопка «три точки» + выпадающая панель), клик вне него закрывает меню.
import { RefObject, useEffect } from "react";

export function useOutsideClick<T extends HTMLElement>(
  ref: RefObject<T | null>,
  onClose: () => void,
  active: boolean,
) {
  useEffect(() => {
    if (!active) return;
    function onDown(event: MouseEvent | TouchEvent) {
      const el = ref.current;
      if (!el) return;
      if (!el.contains(event.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("touchstart", onDown, true);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("touchstart", onDown, true);
    };
  }, [ref, active, onClose]);
}
