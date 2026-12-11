// Превью шаблонов: картинки плиток в каталоге.
// Лежат в src/assets/templates, собираются Vite как URL.
const files = import.meta.glob<string>("../../assets/templates/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

export function templatePreview(id: string): string {
  return files[`../../assets/templates/${id}.png`] ?? "";
}

export const TEMPLATE_DESCRIPTIONS: Record<string, string> = {
  image_stack: "Картинки друг под другом с подписями",
  carousel: "Галерея картинок с листанием",
  gif: "Анимированная картинка",
  video: "Видео по ссылке",
  audio: "Аудио с записью и скриптом",
  voice: "Ученик записывает свой ответ",
  word_bank: "Слова перетаскиваются в пропуски",
  cloze_enter: "Ученик вписывает слово в пропуск",
  cloze_select: "Выбор формы слова из списка",
  drag_word_image: "Слово перетаскивается к картинке",
  enter_word_image: "Ввод слова под картинкой",
  select_word_image: "Выбор слова под картинкой",
  test: "Вопросы с вариантами ответа",
  true_false: "Истина, ложь или не сказано",
  sentence: "Собрать предложение из слов",
  columns: "Распределить слова по колонкам",
  text_order: "Расставить абзацы по порядку",
  unscramble: "Собрать слово из букв",
  match_words: "Найти пары слов",
  article: "Статья с форматированием",
  essay: "Письменный ответ ученика",
  text: "Текст без заданий",
  wordlist: "Словарь с карточками слов",
  note: "Заметка для ученика",
  private_note: "Заметка только для учителя",
  link: "Ссылка на внешний ресурс",
  divider: "Разделитель между заданиями",
  miro: "Интерактивная доска Miro",
  pdf: "PDF по ссылке",
  wordwall: "Упражнение Wordwall",
  learningapps: "Упражнение Learningapps",
};

// Пять категорий, как просил заказчик: изображения, текст, аудио, задания, сервисы.
export const PICKER_GROUPS: { title: string; ids: string[] }[] = [
  {
    title: "Изображения",
    ids: ["image_stack", "carousel", "gif"],
  },
  {
    title: "Текст и заметки",
    ids: ["text", "article", "essay", "note", "private_note", "wordlist", "divider"],
  },
  {
    title: "Аудио",
    ids: ["audio", "video", "voice"],
  },
  {
    title: "Задания с ответами",
    ids: [
      "word_bank",
      "cloze_enter",
      "cloze_select",
      "drag_word_image",
      "enter_word_image",
      "select_word_image",
      "test",
      "true_false",
      "sentence",
      "columns",
      "text_order",
      "unscramble",
      "match_words",
    ],
  },
  {
    title: "Внешние сервисы",
    ids: ["link", "miro", "pdf", "wordwall", "learningapps"],
  },
];
