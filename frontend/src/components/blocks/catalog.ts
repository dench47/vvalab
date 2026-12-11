// Каталог «Выбор шаблона»: группы и названия шаблонов.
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
  Brain,
  ScanLine,
} from "lucide-react";
import type { BlockType } from "../../types";

export type CatalogItem = {
  id: string;
  title: string;
  group: string;
  icon: LucideIcon;
  blockType: BlockType;
  variant?: string;
};

export const CATALOG: CatalogItem[] = [
  // ИЗОБРАЖЕНИЯ
  { id: "image_stack", title: "Изображение друг под другом", group: "ИЗОБРАЖЕНИЯ", icon: ImageIcon, blockType: "image_stack" },
  { id: "carousel", title: "Изображение в карусели", group: "ИЗОБРАЖЕНИЯ", icon: ImageIcon, blockType: "carousel" },
  { id: "gif", title: "GIF анимация", group: "ИЗОБРАЖЕНИЯ", icon: ImageIcon, blockType: "gif" },
  // АУДИО И ВИДЕО
  { id: "video", title: "Видео", group: "АУДИО И ВИДЕО", icon: Video, blockType: "video" },
  { id: "audio", title: "Аудиозапись", group: "АУДИО И ВИДЕО", icon: Volume2, blockType: "audio" },
  { id: "voice", title: "Запись аудио", group: "АУДИО И ВИДЕО", icon: Mic, blockType: "voice" },
  // СЛОВА И ПРОПУСКИ
  { id: "word_bank", title: "Перенести слово к пропуску", group: "СЛОВА И ПРОПУСКИ", icon: ArrowDownUp, blockType: "word_bank" },
  { id: "cloze_enter", title: "Ввести слово в пропуск", group: "СЛОВА И ПРОПУСКИ", icon: Keyboard, blockType: "cloze", variant: "enter" },
  { id: "cloze_select", title: "Выбрать форму слова к пропуску", group: "СЛОВА И ПРОПУСКИ", icon: ListChecks, blockType: "cloze", variant: "select" },
  { id: "drag_word_image", title: "Перенести слово к изображению", group: "СЛОВА И ПРОПУСКИ", icon: ArrowDownUp, blockType: "drag_word_image" },
  { id: "enter_word_image", title: "Ввести слово к изображению", group: "СЛОВА И ПРОПУСКИ", icon: Keyboard, blockType: "enter_word_image" },
  { id: "select_word_image", title: "Выбрать форму слова к изображению", group: "СЛОВА И ПРОПУСКИ", icon: ListChecks, blockType: "select_word_image" },
  // ТЕСТЫ
  { id: "test", title: "Тест", group: "ТЕСТЫ", icon: ListChecks, blockType: "test" },
  { id: "true_false", title: "Ложь, истина, неопределённо", group: "ТЕСТЫ", icon: Layers, blockType: "true_false" },
  // РАССТАВЬ ПО ПОРЯДКУ
  { id: "sentence", title: "Предложение из слов", group: "РАССТАВЬ ПО ПОРЯДКУ", icon: Puzzle, blockType: "sentence" },
  { id: "columns", title: "Отсортировать слова по колонкам", group: "РАССТАВЬ ПО ПОРЯДКУ", icon: ListTree, blockType: "columns" },
  { id: "text_order", title: "Расставить текст по порядку", group: "РАССТАВЬ ПО ПОРЯДКУ", icon: ArrowDownUp, blockType: "text_order" },
  { id: "unscramble", title: "Составить слово из букв", group: "РАССТАВЬ ПО ПОРЯДКУ", icon: Type, blockType: "unscramble" },
  { id: "match_words", title: "Сопоставить слова", group: "РАССТАВЬ ПО ПОРЯДКУ", icon: Link2, blockType: "match_words" },
  // РАБОТА С ТЕКСТОМ
  { id: "article", title: "Статья", group: "РАБОТА С ТЕКСТОМ", icon: FileText, blockType: "article" },
  { id: "essay", title: "Сочинение", group: "РАБОТА С ТЕКСТОМ", icon: MessageSquare, blockType: "essay" },
  { id: "text", title: "Текст", group: "РАБОТА С ТЕКСТОМ", icon: FileText, blockType: "text" },
  // ДРУГОЕ
  { id: "wordlist", title: "Набор слов для изучения", group: "ДРУГОЕ", icon: Brain, blockType: "wordlist" },
  { id: "note", title: "Заметка", group: "ДРУГОЕ", icon: StickyNote, blockType: "note" },
  { id: "private_note", title: "Заметка (только вам)", group: "ДРУГОЕ", icon: StickyNote, blockType: "private_note" },
  { id: "link", title: "Ссылка", group: "ДРУГОЕ", icon: Link2, blockType: "link" },
  { id: "divider", title: "Разделяющая линия", group: "ДРУГОЕ", icon: Square, blockType: "divider" },
  // ВНЕШНИЕ СЕРВИСЫ
  { id: "wordwall", title: "Wordwall", group: "ВНЕШНИЕ СЕРВИСЫ", icon: ScanLine, blockType: "embed", variant: "wordwall" },
  { id: "learningapps", title: "Learningapps", group: "ВНЕШНИЕ СЕРВИСЫ", icon: ScanLine, blockType: "embed", variant: "learningapps" },
  { id: "miro", title: "Miro", group: "ВНЕШНИЕ СЕРВИСЫ", icon: ScanLine, blockType: "embed", variant: "miro" },
  { id: "pdf", title: "PDF по ссылке", group: "ВНЕШНИЕ СЕРВИСЫ", icon: ScanLine, blockType: "embed", variant: "pdf" },
];

export const CATALOG_GROUPS = [
  "ИЗОБРАЖЕНИЯ",
  "АУДИО И ВИДЕО",
  "СЛОВА И ПРОПУСКИ",
  "ТЕСТЫ",
  "РАССТАВЬ ПО ПОРЯДКУ",
  "РАБОТА С ТЕКСТОМ",
  "ДРУГОЕ",
  "ВНЕШНИЕ СЕРВИСЫ",
];
