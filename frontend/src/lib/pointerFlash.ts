// Мигающая рамка «указки»/«Внимания» на объекте: подсветка и прокрутка к нему.
//
// Адресация объектов общая для учителя и ученика: каждая семантическая единица
// получает data-target-id (ex-<blockId>-<role>). Рамка рисуется дочерним
// оверлеем .pointer-blink (стили — index.css), а не заливкой самого объекта:
// так подсветка не ломает вёрстку и не перекрывает клики.

export type PointerFlashKind = "pointer" | "attention";

// Старые вкладки могли прислать устаревший адрес — подстраховываемся.
const ALIASES: Array<[RegExp, string]> = [
  [/-(?:block|all)$/, "-all"],
];

function resolveTarget(targetId: string): HTMLElement | null {
  const candidates = [targetId];
  for (const [re, replacement] of ALIASES) {
    if (re.test(targetId)) {
      const alias = targetId.replace(re, replacement);
      if (!candidates.includes(alias)) candidates.push(alias);
    }
  }
  for (const id of candidates) {
    const el = document.querySelector(`[data-target-id="${CSS.escape(id)}"]`);
    if (el) return el as HTMLElement;
  }
  return null;
}

/**
 * Подсветить объект и прокрутить к нему экран. Возвращает функцию очистки:
 * её нужно вернуть из useEffect, чтобы рамка снялась при следующем событии.
 *
 * Компонент ученика может отрисоваться чуть позже события (первая загрузка
 * комнаты/домашки), поэтому пару секунд пробуем найти цель повторно.
 */
export function showPointerFlash(
  targetId: string,
  kind: PointerFlashKind = "pointer",
  opts?: { attempts?: number; retryMs?: number; durationMs?: number },
): () => void {
  const attempts = opts?.attempts ?? 10;
  const retryMs = opts?.retryMs ?? 120;
  const durationMs = opts?.durationMs ?? 1700;
  let tries = 0;
  let overlay: HTMLDivElement | null = null;
  let timer = 0;

  const tick = () => {
    const el = resolveTarget(targetId);
    if (!el) {
      if (tries++ < attempts) timer = window.setTimeout(tick, retryMs);
      return;
    }
    el.style.scrollMarginTop = "80px";
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    // оверлей позиционируется относительно объекта
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    overlay = document.createElement("div");
    overlay.className = `pointer-blink${kind === "attention" ? " pointer-blink--attention" : ""}`;
    el.appendChild(overlay);
    timer = window.setTimeout(() => {
      overlay?.remove();
      overlay = null;
    }, durationMs);
  };

  tick();

  return () => {
    window.clearTimeout(timer);
    overlay?.remove();
    overlay = null;
  };
}
