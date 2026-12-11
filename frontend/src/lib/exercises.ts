// Упражнения урока: блок с номером («1.2») + все следующие блоки без номера,
// которые к нему относятся (картинка-задание и вопросы под ней — одно упражнение).
// Нумерация уже так устроена (numberBlocks): номер получает только блок с заголовком,
// блоки без заголовка — продолжение предыдущего упражнения. Здесь то же правило,
// но сгруппированное в объекты — по нему работает домашняя работа и выбор упражнений.
import type { Block } from "../types";

export type Exercise = {
  // номер вида «1.2» или null, если блок идёт до первого упражнения
  number: string | null;
  // заголовок первого блока (для списков)
  title: string;
  blocks: Block[];
  key: number;
};

const bodyOf = (b: Block) => String((b.payload as { body?: string })?.body || "").trim();
const headingOf = (b: Block) => String((b.payload as { heading?: string })?.heading || "").trim();

export function isSectionMarker(b: Block): boolean {
  const body = bodyOf(b);
  return b.type === "text" && body.startsWith("— ") && body.endsWith(" —");
}

export function exercisesOf(blocks: Block[], numbers: Map<number, string>): Exercise[] {
  const out: Exercise[] = [];
  let cur: Exercise | null = null;
  for (const b of blocks) {
    if (isSectionMarker(b)) {
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    const num = numbers.get(b.id) ?? null;
    if (num) {
      if (cur) out.push(cur);
      cur = { number: num, title: headingOf(b), blocks: [b], key: b.id };
    } else if (cur) {
      cur.blocks.push(b);
    } else {
      cur = { number: null, title: headingOf(b), blocks: [b], key: b.id };
    }
  }
  if (cur) out.push(cur);
  return out;
}

// Развернуть набор id до полных упражнений: выбрал картинку — в ДЗ попали и вопросы.
export function expandToExercises(blocks: Block[], numbers: Map<number, string>, ids: number[]): number[] {
  const want = new Set(ids);
  const out: number[] = [];
  for (const ex of exercisesOf(blocks, numbers)) {
    if (ex.blocks.some((b) => want.has(b.id))) {
      for (const b of ex.blocks) out.push(b.id);
    }
  }
  return out;
}

// Упражнение, которому принадлежит блок.
export function exerciseOf(blocks: Block[], numbers: Map<number, string>, blockID: number): Exercise | null {
  return exercisesOf(blocks, numbers).find((ex) => ex.blocks.some((b) => b.id === blockID)) ?? null;
}

// ── Раскладка блоков (комната урока, домашка) ─────────────────────────────
// Порядок и колонки задаёт ТОЛЬКО учитель в редакторе урока:
//   блок идёт в общий поток;
//   блок с splitWithPrev встаёт справа от предыдущего («две колонки»).
// Никаких эвристик по типам блоков: что автор выставил — то и видят учитель
// и ученик. Одна и та же функция используется во всех экранах.
export type BlockRow = { left: Block; right: Block[] } | { single: Block };

export function layoutRows(blocks: Block[]): BlockRow[] {
  const out: BlockRow[] = [];
  let i = 0;
  while (i < blocks.length) {
    const left = blocks[i];
    const next = blocks[i + 1];
    if (next && next.splitWithPrev) {
      const right: Block[] = [next];
      let j = i + 2;
      while (j < blocks.length && blocks[j].splitWithPrev) {
        right.push(blocks[j]);
        j++;
      }
      out.push({ left, right });
      i = j;
      continue;
    }
    out.push({ single: left });
    i++;
  }
  return out;
}

// Блок упражнения, который открывает «Редактировать упражнение»:
// первое интерактивное задание упражнения (иначе — первый блок).
const TASK_BLOCK_TYPES = new Set([
  "test", "true_false", "cloze", "word_bank", "sentence", "text_order", "match_words", "columns",
  "unscramble", "drag_word_image", "enter_word_image", "select_word_image", "essay", "voice",
]);

export function mainBlockOf(ex: Exercise): Block {
  return ex.blocks.find((b) => TASK_BLOCK_TYPES.has(b.type)) ?? ex.blocks[0];
}
