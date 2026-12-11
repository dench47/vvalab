// Рендер размеченного текста: чистим опасное и вставляем как HTML.
// Тексты уроков приходят с <b>/<br>/<span style>; ученик должен видеть
// форматирование, а не теги. Заливки фона (background-color) убираем:
// в теме «Тетрадь» они выглядят как случайные цветные маркеры.
export function sanitizeHtml(input: string): string {
  return String(input || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?<\/object>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "")
    // заливки с url() и картинками убираем, а цветное выделение текста оставляем
    .replace(/(^|[;"'])\s*background(?:-color|-image)?\s*:\s*[^;"']*url\([^)]*\)[^;"']*;?/gi, "$1")
    .replace(/\sbgcolor\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
    .replace(/\sstyle\s*=\s*(["'])\s*;?\s*\1/gi, "")
;
}

// Заголовки упражнений приходят с HTML — показываем их как обычный текст.
export function htmlToText(input: string): string {
  const s = String(input || "");
  if (!s) return "";
  if (typeof document === "undefined") {
    return s
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .trim();
  }
  const el = document.createElement("div");
  el.innerHTML = s.replace(/<br\s*\/?>/gi, "\n");
  return (el.textContent || "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export default function Html({ html, className }: { html: string; className?: string }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}
