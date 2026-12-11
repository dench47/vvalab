// Типы под Go-модели (backend/internal/store/models.go).

export type Me = {
  id: number;
  email: string;
  name: string;
  brandName: string;
  tagline: string;
  about: string;
  contacts: string;
  photoUrl: string;
};

// публичная витрина и контакты преподавателя (видны без входа)
export type PublicTeacher = {
  brandName: string;
  name: string;
  tagline: string;
  about: string;
  contacts: string;
  photoUrl: string;
};

// заявка «стать учеником» с витрины
export type Application = {
  id: number;
  name: string;
  contact: string;
  note: string;
  status: "new" | "accepted" | "declined";
  studentId: number | null;
  createdAt: string;
};

// сообщение переписки ученик↔учитель
export type Message = {
  id: number;
  studentId: number;
  sender: "teacher" | "student";
  text: string;
  createdAt: string;
};

export type Notifications = {
  newApplications: number;
  unreadMessages: number;
  homework: number; // непрочитанные уведомления колокольчика (сдача ДЗ и т.п.)
};

export type NotificationItem = {
  id: number;
  kind: string;
  title: string;
  text: string;
  link: string;
  readAt: string | null;
  createdAt: string;
};

export type ScheduleSlot = {
  id: number;
  title: string;
  startsAt: string;
  minutes: number;
  studentId: number | null;
  student: string | null;
  linkUrl: string;
  note: string;
};

export type Course = {
  id: number;
  folderId?: number | null; // папка, в которой лежит курс
  title: string;
  description: string;
  archived: boolean;
  coverUrl?: string; // обложка-плитка (/media/…), пусто — монограмма
};

export type Module = {
  id: number;
  title: string;
  parentId?: number; // есть — это секция внутри модуля
  coverUrl?: string; // картинка раздела (/media/…), пусто — плашка с буквой
};

export type ModuleTree = Module & {
  lessons: Lesson[];
};

export type CourseTree = Course & {
  modules: ModuleTree[];
};

export type LessonWithCourse = Lesson & {
  courseId: number;
};

export type Lesson = {
  id: number;
  title: string;
  published: boolean;
  coverUrl?: string; // картинка урока в списке раздела
  description?: string; // описание урока (окно «Редактировать урок»)
  tags?: Record<string, unknown>; // теги урока
  options?: Record<string, unknown>; // переключатели оформления
  timeLimitSec?: number; // лимит на прохождение, 0/нет — без таймера
};

// Типы блоков.
export type BlockType =
  | "text" | "article" | "note" | "private_note" | "divider"
  | "image_stack" | "carousel" | "gif" | "audio" | "video"
  | "link" | "embed" | "test" | "true_false"
  | "cloze" | "word_bank" | "sentence" | "text_order" | "match_words" | "columns"
  | "wordlist" | "unscramble" | "essay" | "voice"
  | "drag_word_image" | "enter_word_image" | "select_word_image";

export type Block = {
  id: number;
  type: BlockType;
  payload: unknown;
  answer?: unknown; // только в зоне учителя
  maxAttempts: number; // 1 по умолчанию, 0 = без ограничений
  workbook?: boolean; // блок «Упражнений для ДЗ», а не ленты секций урока
  hidden?: boolean; // скрыт от ученика, виден учителю
  splitWithPrev?: boolean;
  settings?: { autoCheck?: "during" | "after"; timeLimitSec?: number };
};

// Форматы payload/answer (канон — backend/internal/blocks/blocks.go).

export type TextPayload = { heading: string; body: string };
export type DividerPayload = Record<string, never>;

export type ImageItem = { url: string; caption: string };
export type GalleryPayload = { heading: string; items: ImageItem[] };
export type GifPayload = { heading: string; items: { url: string }[] };

export type AudioClip = { url: string; title: string; script: string; showScript: boolean };
export type AudioPayload = { heading: string; clips: AudioClip[] };
export type VideoPayload = { heading: string; url: string; label: string };
export type LinkPayload = { heading: string; url: string; label: string };
export type EmbedPayload = { heading: string; provider: string; url: string; label: string };

export type TestQuestion = { prompt: string; options: string[] };
export type TestPayload = {
  heading: string;
  timed: boolean;
  seconds: number;
  points: boolean;
  multiple?: boolean;
  questions: TestQuestion[];
};
export type TestAnswer = { correct: number[][] };

export type TrueFalsePayload = { heading: string; notStated: boolean; statements: { text: string }[] };
export type TrueFalseAnswer = { answers: string[] };

export type ClozePayload = {
  heading: string;
  mode: "select" | "enter";
  text: string;
  gaps: { options: string[] | null; hint?: string }[];
};
export type ClozeAnswer = { answers: string[][] };

export type WordBankPayload = { heading: string; text: string; words: string[]; extraSlots?: number };
export type WordBankAnswer = { answers: string[][]; extras?: string[] };

export type OrderPayload = { heading: string; items: string[] };
export type OrderAnswer = { order: number[] };

export type MatchPayload = { heading: string; left: string[]; right: string[] };
export type MatchAnswer = { pairs: [number, number][] };

export type ColumnsPayload = { heading: string; columns: string[]; words: string[] };
export type ColumnsAnswer = { columns: number[] };

export type WordlistPayload = { heading: string; lang?: "en" | "de" | "ru"; words: { word: string; translation: string }[] };

export type UnscramblePayload = { heading: string; items: { word: string; tip: string }[] };
export type UnscrambleAnswer = { words: string[] };

export type EssayPayload = { heading: string; prompt: string; image?: string; answerOnly?: boolean };
export type VoicePayload = { heading: string; prompt: string; seconds: number };

export type DragWordImagePayload = { heading: string; images: string[]; words: string[] };
export type DragWordImageAnswer = { map: number[] };
export type EnterWordImagePayload = { heading: string; images: string[] };
export type EnterWordImageAnswer = { answers: string[][] };
export type SelectWordImagePayload = { heading: string; images: string[]; items: { options: string[] }[] };
export type SelectWordImageAnswer = { correct: number[] };

export type MediaUpload = {
  id: number;
  kind: string;
  url: string;
  origName: string;
};

export type FlatLesson = {
  id: number;
  title: string;
  module: string;
  course: string;
  courseId: number;
};

// зона ученика
export type StudentLessonInfo = Lesson & {
  done: number;
  totalTask: number;
};

export type Class = {
  teacherId?: number;
  teacherInRoom?: boolean;
  id: number;
  name: string;
  code: string;
  kind: "individual" | "group" | "marathon";
  pinnedLessonId: number | null;
  pinnedLessonTitle: string;
  studentsCount: number;
  createdAt: string;
};

export type ClassStudent = {
  studentId: number;
  name: string;
  token: string;
  inRoom: boolean;
  online: boolean;
  lastSeen: string | null;
};

export type ClassComment = {
  id: number;
  studentId: number;
  blockId: number;
  targetId: string;
  body: string;
  createdAt: string;
  authorRole?: "teacher" | "student";
  authorId?: number;
  authorName?: string;
  audioUrl?: string;
  audioSeconds?: number;
};

export type ClassChatMessage = {
  id: number;
  role: "teacher" | "student";
  studentId: number | null;
  author: string;
  body: string;
  createdAt: string;
};

export type ZoomSDKInfo = {
  sdkKey: string;
  signature: string;
  meetingNumber: string;
  password: string;
  role: number;
  zak?: string;
  zakError?: string;
};

export type ClassRoomData = {
  teacher?: { id: number; name: string; brandName?: string; email?: string };
  // уроки, которые учитель уже прикреплял к классу (бледные/глаз в «Другом уроке»)
  attachedLessonIds?: number[];
  class: Class;
  lesson: Lesson | null;
  zoomUrl?: string;
  zoomSdk?: ZoomSDKInfo;
  blocks: Block[];
  students: ClassStudent[];
  submissions: Submission[];
  comments: ClassComment[];
  // метка сброса ответов: меняется при «Сбросить ответы», чтобы блоки
  // пересоздались и локальный ввод/подсветка очистились без перезагрузки
  resetAt?: number;
};

export type ClassHomework = {  id: number;
  classId: number;
  studentId: number;
  studentName: string;
  lessonId: number;
  lessonTitle?: string;
  blockIds: number[];
  status: "assigned" | "submitted" | "revision" | "done";
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  timerSeconds?: number;
  timerStartedAt?: string | null;
};

export type ClassStudentStat = {
  studentId: number;
  name: string;
  submissions: number;
  ok: number;
  pending: number;
  homework: string;
};

export type ClassStats = {
  students: number;
  submissions: number;
  ok: number;
  pending: number;
  homeworkWait: number;
  homeworkDone: number;
  perStudent: ClassStudentStat[];
};

export type StudentOverview = {
  name: string;
  avatarUrl: string;
  email: string;
  phone: string;
  courses: (Course & { modules: (Module & { lessons: StudentLessonInfo[] })[] })[];
  soloLessons: StudentLessonInfo[];
};

export type Student = {
  id: number;
  name: string;
  token: string;
  entryCode: string;
  avatarUrl: string;
  email: string;
  phone: string;
  note: string;
  active: boolean;
  createdAt: string;
};

export type SubmissionStatus = "pending" | "auto_ok" | "auto_fail" | "graded";

export type Submission = {
  // индекс поля, выбранного вручную (повторный выбор того же варианта тоже попытка)
  focusField?: number | null;
  id: number;
  studentId: number;
  lessonId: number;
  blockId: number;
  attempt?: number; // номер попытки по (ученик, блок) — идемпотентность WS-кадра
  isTeacher?: boolean; // ответ учителя за ученика
  answer: unknown;
  fieldResults?: boolean[];
  status: SubmissionStatus;
  score: number | null;
  teacherComment: string | null;
  createdAt: string;
  checkedAt: string | null;
};
