// Реестр шаблонов: названия, иконки, дефолты новых блоков
// и разбор текста с пропусками [[верный|вариант|вариант]].
import type { LucideIcon } from "lucide-react";
import {
  ArrowDownUp,
  FileText,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Link2,
  ListChecks,
  MessageSquare,
  Mic,
  Puzzle,
  StickyNote,
  Type,
  Video,
  Volume2,
  ListTree,
  Square,
} from "lucide-react";
import type { Block, BlockType } from "../../types";

export const GAP = "\uFFFC";

export const blockLabels: Record<BlockType, string> = {
  text: "Текст",
  article: "Статья",
  note: "Заметка",
  private_note: "Заметка (только вам)",
  divider: "Разделяющая линия",
  image_stack: "Изображение друг под другом",
  carousel: "Изображение в карусели",
  gif: "GIF анимация",
  audio: "Аудиозапись",
  video: "Видео",
  link: "Ссылка",
  embed: "Внешний сервис",
  test: "Тест",
  true_false: "Верно / неверно / не сказано",
  cloze: "Пропуски",
  word_bank: "Перенести слово к пропуску",
  sentence: "Предложение из слов",
  text_order: "Расставить текст по порядку",
  match_words: "Сопоставить слова",
  columns: "Отсортировать слова по колонкам",
  wordlist: "Набор слов для изучения",
  unscramble: "Составить слово из букв",
  essay: "Сочинение",
  voice: "Запись аудио",
  drag_word_image: "Перенести слово к изображению",
  enter_word_image: "Ввести слово к изображению",
  select_word_image: "Выбрать форму слова к изображению",
};

export const blockIcons: Record<BlockType, LucideIcon> = {
  text: FileText,
  article: FileText,
  note: StickyNote,
  private_note: StickyNote,
  divider: Square,
  image_stack: ImageIcon,
  carousel: ImageIcon,
  gif: ImageIcon,
  audio: Volume2,
  video: Video,
  link: Link2,
  embed: Link2,
  test: ListChecks,
  true_false: Layers,
  cloze: Keyboard,
  word_bank: ArrowDownUp,
  sentence: Puzzle,
  text_order: ArrowDownUp,
  match_words: Link2,
  columns: ListTree,
  wordlist: Type,
  unscramble: Type,
  essay: MessageSquare,
  voice: Mic,
  drag_word_image: ArrowDownUp,
  enter_word_image: Keyboard,
  select_word_image: ListTree,
};

export type BlockDraft = { type: BlockType; payload: unknown; answer: unknown; maxAttempts: number };

// variant: у cloze — "select" | "enter"; у embed — provider.
export function defaultBlock(type: BlockType, variant?: string): BlockDraft {
  const base = { type, maxAttempts: 1 };
  switch (type) {
    case "text":
    case "article":
    case "note":
    case "private_note":
      return { ...base, payload: { heading: "", body: "Новый текст" }, answer: null };
    case "divider":
      return { ...base, payload: {}, answer: null };
    case "image_stack":
    case "carousel":
      return { ...base, payload: { heading: "", items: [{ url: "", caption: "" }] }, answer: null };
    case "gif":
      return { ...base, payload: { heading: "", items: [{ url: "" }] }, answer: null };
    case "audio":
      return { ...base, payload: { heading: "", clips: [{ url: "", title: "", script: "", showScript: false }] }, answer: null };
    case "video":
      return { ...base, payload: { heading: "", url: "", label: "" }, answer: null };
    case "link":
      return { ...base, payload: { heading: "", url: "", label: "" }, answer: null };
    case "embed":
      return { ...base, payload: { heading: "", provider: variant || "wordwall", url: "", label: "" }, answer: null };
    case "test":
      return {
        ...base,
        payload: {
          heading: "",
          timed: false,
          seconds: 300,
          points: false,
          questions: [{ prompt: "", options: ["Вариант 1", "Вариант 2"] }],
        },
        answer: { correct: [[0]] },
      };
    case "true_false":
      return {
        ...base,
        payload: { heading: "", notStated: false, statements: [{ text: "Новое утверждение" }] },
        answer: { answers: ["true"] },
      };
    case "cloze": {
      const mode = variant === "enter" ? "enter" : "select";
      return {
        ...base,
        payload: {
          heading: "",
          mode,
          text: mode === "enter" ? "Новый текст с " + GAP + " пропуском" : "Новый текст с " + GAP + " пропуском",
          gaps: [{ options: mode === "enter" ? null : ["верно", "неверно"], hint: "" }],
        },
        answer: { answers: [["верно"]] },
      };
    }
    case "word_bank":
      return {
        ...base,
        payload: { heading: "", text: "Он " + GAP + " домой.", words: ["пошёл", "дом", "быстро"] },
        answer: { answers: [["пошёл"]] },
      };
    case "sentence":
    case "text_order":
      return {
        ...base,
        payload: { heading: "", items: ["Первый пункт", "Второй пункт"] },
        answer: { order: [0, 1] },
      };
    case "match_words":
      return {
        ...base,
        payload: { heading: "", left: ["a", "b"], right: ["1", "2"] },
        answer: { pairs: [[0, 0], [1, 1]] },
      };
    case "columns":
      return {
        ...base,
        payload: { heading: "", columns: ["Колонка 1", "Колонка 2"], words: ["слово"] },
        answer: { columns: [0] },
      };
    case "wordlist":
      return { ...base, payload: { heading: "", lang: "en", words: [{ word: "word", translation: "" }] }, answer: null };
    case "unscramble":
      return { ...base, payload: { heading: "", items: [{ word: "word", tip: "" }] }, answer: { words: ["word"] } };
    case "essay":
      return { ...base, payload: { heading: "", prompt: "" }, answer: null };
    case "voice":
      return { ...base, payload: { heading: "", prompt: "", seconds: 60 }, answer: null };
    case "drag_word_image":
      return { ...base, payload: { heading: "", images: [""], words: [""] }, answer: { map: [0] } };
    case "enter_word_image":
      return { ...base, payload: { heading: "", images: [""] }, answer: { answers: [[""]] } };
    case "select_word_image":
      return { ...base, payload: { heading: "", images: [""], items: [{ options: ["", ""] }] }, answer: { correct: [0] } };
  }
}

/* ── текст с пропусками ── */
export type ParsedGaps = {
  text: string;
  mode: "select" | "enter";
  gaps: { options: string[] | null }[];
  answers: string[][];
};

// «I [[went|go|gone]] to school» → текст с ￼ + варианты/ответы
export function parseGapsText(raw: string): ParsedGaps | { error: string } {
  const gaps: { options: string[] | null }[] = [];
  const answers: string[][] = [];
  let mixed = false;
  let select = false;
  let out = "";
  let last = 0;
  const re = /\[\[([^\]]*)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const items = m[1].split("|").map((s) => s.trim()).filter(Boolean);
    if (!items.length) return { error: "пустой пропуск [[…]]" };
    out += raw.slice(last, m.index) + GAP;
    last = m.index + m[0].length;
    if (items.length === 1) {
      mixed = true;
      gaps.push({ options: null });
      answers.push([items[0]]);
    } else {
      select = true;
      gaps.push({ options: items });
      answers.push([items[0]]);
    }
  }
  out += raw.slice(last);
  if (!gaps.length) return { error: "добавьте хотя бы один пропуск [[ответ]]" };
  if (select && mixed) {
    return { error: "в режиме списка у каждого пропуска должно быть 2+ варианта: [[верный|лишний]]" };
  }
  const mode = select ? "select" : "enter";
  if (mode === "select") {
    for (let i = 0; i < gaps.length; i++) gaps[i].options = gaps[i].options ?? [];
  }
  return { text: out, mode: mode as "select" | "enter", gaps, answers };
}

// обратно в редактируемый вид [[верный|лишний|…]]
export function gapsToText(text: string, gaps: { options?: string[] | null }[], answers: string[][]): string {
  const parts = String(text || "").split(GAP);
  return parts
    .map((p, i) => {
      if (i === parts.length - 1) return p;
      const opts = gaps[i]?.options || null;
      const corr = answers[i]?.[0] ?? "";
      const inner = opts && opts.length > 1 ? [corr, ...opts.filter((o) => o !== corr)].join("|") : corr;
      return p + "[[" + inner + "]]";
    })
    .join("");
}

// Секция — текстовый блок-маркер «— Название —».
// Читаем и новый body, и старый text, чтобы не потерять уже созданные секции.
export function sectionTitle(block: Block): string | null {
  if (block.type !== "text") return null;
  const p = block.payload as { text?: string; body?: string };
  const raw = typeof p.body === "string" ? p.body : typeof p.text === "string" ? p.text : "";
  const m = raw.trim().match(/^—\s*(.+?)\s*—$/);
  return m ? m[1] : null;
}
