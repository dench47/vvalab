// Нумерация упражнений:
// бейдж «1.N», N — порядковый номер блока с заголовком внутри раздела, счётчик
// сбрасывается на каждом разделе. Блоки без заголовка — продолжение предыдущего
// упражнения, номер не расходуют. Заголовок упражнения может висеть и на
// не-интерактивном блоке (картинка-задание в ВПР, текст-инструкция), поэтому
// тип не фильтруется по списку интерактивных: расходует любой блок с заголовком.
import type { Block } from "../types";

// Первая цифра бейджа: всегда «1».
// Если у урока появится поле «часть» — брать из него.
const NUMBER_PREFIX = "1";

// Служебные типы упражнением не считаются (как в конструкторе LessonEditor).
// статья с заголовком — такое же упражнение (например «4. Read an article»),
// без заголовка она просто текст и номера не получает
const NOT_EXERCISE = new Set(["note", "private_note", "divider"]);

const headingOf = (b: Block) =>
  String((b.payload as { heading?: string })?.heading || "").trim();

const isSectionMarker = (b: Block) => {
  const body = String((b.payload as { body?: string })?.body || "").trim();
  return b.type === "text" && body.startsWith("— ") && body.endsWith(" —");
};

const isAnswerOnlyEssay = (b: Block) =>
  b.type === "essay" && (b.payload as { answerOnly?: boolean })?.answerOnly === true;

export function numberBlocks(
  blocks: Block[],
  { skipHidden = false, sections = true }: { skipHidden?: boolean; sections?: boolean } = {},
): Map<number, string> {
  const map = new Map<number, string>();
  let n = 0;
 // Ссылки с общим заголовком — одно упражнение: номер только у первой.
  let linkGroupHeading: string | null = null;
  let inLinkGroup = false;
  for (const b of blocks) {
    if (isSectionMarker(b)) {
      if (sections) n = 0;
      inLinkGroup = false;
      continue;
    }
    if (skipHidden && b.hidden) continue;
    if (NOT_EXERCISE.has(b.type) || isAnswerOnlyEssay(b)) {
      inLinkGroup = false;
      continue;
    }
    if (b.type === "link") {
      const h = headingOf(b);
      if (inLinkGroup && (!h || h === linkGroupHeading)) continue;
      inLinkGroup = true;
      linkGroupHeading = h;
      if (h) map.set(b.id, `${NUMBER_PREFIX}.${++n}`);
      continue;
    }
    inLinkGroup = false;
    if (!headingOf(b)) continue;
    map.set(b.id, `${NUMBER_PREFIX}.${++n}`);
  }
  return map;
}
