// Комната класса: общий рендер для учителя и ученика.
import ClassCallPanel from "./ClassCallPanel";
import {
  AllWordsDialog,
  DictionaryPanel,
  DictionaryToast,
  DictPopover,
  DuplicateWordDialog,
  useDictionary,
  WordTrainingDialog,
  type DictWord,
} from "./Dictionary";
import type { ClassSocket } from "../../events";
import { useOutsideClick } from "../../lib/useOutsideClick";
import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  ArrowLeft,
  GripVertical,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  BookOpen,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  MessageCircle,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  RotateCcw,
  Send,
  Timer,
  Play,
  Pause,
  Check,
  Trash2,
  Users,
  Volume2,
  ChevronUp,
  X,  ChevronDown,  ChevronLeft,  Rocket,
  LogOut,
  Plus,  CalendarDays,
  BarChart3,
  Flag,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api";
import AddStudentDialog from "./AddStudentDialog";
import ExerciseEditorDialog from "../blocks/ExerciseEditorDialog";
import { BlockTimerGate, useBlockTimers } from "../BlockTimer";
import StudentRoomHeader from "./StudentRoomHeader";
import { TemplatePickerDialog } from "../blocks/TemplatePicker";
import { defaultBlock } from "../blocks/payloads";
import type { CatalogItem } from "../blocks/catalog";
import ConfirmReset from "../teacher/ConfirmReset";
import type { Block, ClassChatMessage, ClassHomework, ClassRoomData, Submission } from "../../types";
import { numberBlocks } from "../../lib/numbering";
import { showPointerFlash } from "../../lib/pointerFlash";
import { exercisesOf, exerciseOf, layoutRows } from "../../lib/exercises";
import { mergeSubmission, dropSubmissions } from "../../lib/submissions";
import TaskView, { TaskBody, TargetPrefix, TaskNumberContext, FieldAttemptsContext, FieldResultsContext, FieldCommentsContext, type SubmitResult } from "../student/TaskViews";
type RoomCell = { col: 1 | 2 | "full"; row: number; span: number };
function roomGrid(blocks: Block[]): Map<number, RoomCell> {
  const out = new Map<number, RoomCell>();
  let row = 1;
  let i = 0;
  while (i < blocks.length) {
    const left = blocks[i];
    const next = blocks[i + 1];
    if (next && next.splitWithPrev) {
      out.set(left.id, { col: 1, row, span: 1 });
      let j = i + 1;
      let k = 0;
      while (j < blocks.length && blocks[j].splitWithPrev) {
        out.set(blocks[j].id, { col: 2, row: row + k, span: 1 });
        j++;
        k++;
      }
      row += Math.max(1, k);
      i = j;
      continue;
    }
    out.set(left.id, { col: "full", row, span: 2 });
    row++;
    i++;
  }
  return out;
}

type StudentBlockGroup = { prompts: Block[]; task: Block } | { single: Block };
function studentBlockGroups(blocks: Block[]): StudentBlockGroup[] {
  const out: StudentBlockGroup[] = [];
  let i = 0;
  while (i < blocks.length) {
    const left = blocks[i];
    const next = blocks[i + 1];
    if (next && next.splitWithPrev) {
      out.push({ prompts: [left], task: next });
      i += 2;
      continue;
    }
    out.push({ single: left });
    i++;
  }
  return out;
}

const INTERACTIVE = new Set([
  "test", "true_false", "cloze", "word_bank", "sentence", "text_order",
  "match_words", "columns", "unscramble", "drag_word_image",
  "enter_word_image", "select_word_image", "essay", "voice",
]);

type Section = { title: string; blocks: Block[] };

function sectionsOf(blocks: Block[]): Section[] {
  const out: Section[] = [];
  let cur: Section = { title: "", blocks: [] };
  for (const b of blocks) {
    const body = String((b.payload as { body?: string })?.body || "").trim();
    if (b.type === "text" && body.startsWith("— ") && body.endsWith(" —")) {
      if (cur.blocks.length) out.push(cur);
      cur = { title: body.slice(2, -2).trim(), blocks: [] };
    } else {
      cur.blocks.push(b);
    }
  }
  if (cur.blocks.length) out.push(cur);
  return out;
}

function ClassMenuItem({ icon, href, children }: { icon: React.ReactNode; href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      className="flex items-center gap-2.5 px-4 py-2.5 text-left font-semibold text-ink hover:bg-page"
    >
      {icon} {children}
    </a>
  );
}


type LessonFinishState = { rating: number; finishedAt: string };
const FINISH_RATINGS = [
  { value: 1, emoji: "🙂", label: "Неплохо" },
  { value: 2, emoji: "😎", label: "Хорошо" },
  { value: 3, emoji: "🤩", label: "Удивительно" },
];

function FinishLessonPanel({
  role,
  title,
  finish,
  onStart,
  onUndo,
  onBack,
}: {
  role: "teacher" | "student";
  title: string;
  finish: LessonFinishState | null;
  onStart: () => void;
  onUndo: () => void;
  onBack: () => void;
}) {
  const rating = FINISH_RATINGS.find((r) => r.value === finish?.rating);
  return (
    <div className="mx-auto max-w-3xl rounded-card border border-hairline bg-white px-6 py-8">
      <h1 className="mb-6 text-2xl font-bold">{finish ? "Завершить урок" : "Завершить урок"}</h1>
      <div className="border-t border-hairline pt-8 text-center">
        <div className="relative mx-auto grid h-24 w-24 place-items-center rounded-lg bg-amber-100 text-3xl font-semibold text-amber-500">
          {title.trim().charAt(0).toUpperCase() || "L"}
          {finish && (
            <span className="absolute -bottom-2 -right-2 grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-emerald-500 text-white">
              <Check size={18} strokeWidth={3} />
            </span>
          )}
        </div>
        <div className="mt-3 text-xl font-bold">{title}</div>
        <div className="mt-5 text-lg font-semibold">{finish ? "Урок завершён" : "Завершение урока"}</div>
        <p className="mt-2 text-sm text-ink-soft">
          {finish ? "Вы отметили этот урок как завершённый" : "Если вы закончили выполнение урока, завершите его"}
        </p>
        {!finish && role === "teacher" && (
          <button onClick={onStart} className="mt-5 rounded-lg bg-brand px-6 py-2.5 text-sm font-semibold text-white">
            Завершить урок
          </button>
        )}
        {finish && (
          <div className="mt-6 rounded-xl border border-hairline p-4">
            <div className="text-sm font-semibold">Оценка за урок</div>
            {rating ? (
              <div className="mt-4 flex items-end justify-center gap-10">
                {FINISH_RATINGS.map((r) => (
                  <div key={r.value} className={`flex flex-col items-center gap-1 ${r.value === rating.value ? "opacity-100" : "opacity-30"}`}>
                    <span className="text-4xl">{r.emoji}</span>
                    <span className="text-sm font-semibold">{r.label}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-2 text-sm text-ink-soft">Без оценки</div>
            )}
          </div>
        )}
        <div className="mt-6 flex flex-wrap gap-2 border-t border-hairline pt-5 text-left">
          {finish && role === "teacher" && (
            <button onClick={onUndo} className="rounded-lg border border-hairline bg-white px-4 py-2 text-sm font-semibold text-ink">
              Отменить завершение
            </button>
          )}
          <button onClick={onBack} className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-page px-4 py-2 text-sm font-semibold">
            <ArrowLeft size={15} /> Назад
          </button>
        </div>
      </div>
    </div>
  );
}

export default function RoomView({
  role,
  socket,
  initialTab = "lesson",
  teacherProfile,
  data,
  token,
  onPoint,
  onAttention,
  pointerMode,
  setPointerMode,
  flashBlock,
  flashKind,
  onRefresh,
  onTimer,
  timerSignal,
  onOpenPicker,
  previewMode = false,
  onBackToPicker,
  onPinLesson,
  onBlockReset,
  blockReset,
  onFollow,
  followSignal,
  finishSignal,
}: {
  role: "teacher" | "student";
  initialTab?: "lesson" | "homework";
  socket?: ClassSocket | null;
  teacherProfile?: { id?: number; brandName?: string; email?: string } | null;
  data: ClassRoomData;
  token?: string;
  onPoint?: (targetId: string) => void;
  onAttention?: (targetId: string) => void;
  pointerMode?: boolean;
  setPointerMode?: (v: boolean) => void;
  flashBlock?: string | null;
  flashKind?: "pointer" | "attention" | null;
  onRefresh: () => void;
  onTimer?: (seconds: number | null, state?: "idle" | "running" | "paused" | "finished") => void;
  timerSignal?: { seconds: number; running: boolean; seq: number } | null;
  onOpenPicker?: () => void; // «Другой урок»: открыть выбор урока не выходя из комнаты
  // предпросмотр урока: учитель смотрит урок до закрепления в классе
  previewMode?: boolean;
  onBackToPicker?: () => void;
  onPinLesson?: () => void;
  // сброс ответов по упражнению без полной перезагрузки комнаты
  onBlockReset?: (blockId: number) => void;
  // метки сброса по конкретному упражнению (остальные блоки не пересоздаются)
  blockReset?: Record<number, number>;
  onFollow?: (sectionIndex: number, tab: "lesson" | "homework", lessonId?: number) => void; // «За мной»: позвать учеников в свой раздел
  followSignal?: { sectionIndex: number; seq: number } | null; // учитель позвал — ученик переезжает
  finishSignal?: { rating: number; finishedAt: string; seq: number } | null;
}) {
  const [lessonInfoOpen, setLessonInfoOpen] = useState(false);
  const [previewBarHidden, setPreviewBarHidden] = useState(false);
  const [lessonInfo, setLessonInfo] = useState<{ title: string; coverUrl?: string; moduleTitle?: string } | null>(null);
  const [lessonCourseId, setLessonCourseId] = useState<number | null>(null);
  const lessonInfoRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(lessonInfoRef, () => setLessonInfoOpen(false), lessonInfoOpen);

  // данные учебника для карточки «Текущий урок» (как в предпросмотре)
  useEffect(() => {
    if (!lessonInfoOpen || !data.lesson) return;
    if (role === "student") {
      // ученику не дергаем учительские /api/courses/... — иначе 401 и выброс на логин
      setLessonInfo({ title: data.lesson.title });
      return;
    }
    let alive = true;
    const lessonID = data.lesson.id;
    api
      .get<{ courseId: number }>(`/api/courses/lessons/${lessonID}`)
      .then((l) => {
        if (!alive) return;
        setLessonCourseId(l.courseId);
        return api.get<{ title: string; coverUrl?: string; modules: { title: string; lessons: { id: number }[] }[] }>(
          `/api/courses/${l.courseId}`,
        );
      })
      .then((tree) => {
        if (!alive || !tree) return;
        const mod = (tree.modules ?? []).find((m) => (m.lessons ?? []).some((l) => l.id === lessonID));
        setLessonInfo({ title: tree.title, coverUrl: tree.coverUrl, moduleTitle: mod?.title });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [lessonInfoOpen, data.lesson?.id, role]);

  const nav = useNavigate();
  const sections = useMemo(
    () => sectionsOf(role === "student" ? data.blocks.filter((b) => !b.hidden) : data.blocks),
    [data.blocks, role],
  );
  const [index, setIndex] = useState(() => {
    // переход по «За мной» из другой страницы (например, из домашки)
    const raw = new URLSearchParams(window.location.search).get("section");
    const n = raw === null ? 0 : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  });
  const section = sections[Math.min(index, sections.length - 1)] ?? { title: "", blocks: [] };
 // Импортированные уроки часто приносят безымянные разделы «Section 1»: в комнате
  // вместо них показываем название урока (как в шапке домашней работы).
  const sectionTitleFor = (i: number) => {
    const t = (sections[i]?.title ?? "").trim();
    const generic = !t || /^section\s*\d+$/i.test(t);
    return generic ? ((data.lesson?.title ?? "").trim() || `Раздел ${i + 1}`) : t;
  };
  const roomCells = roomGrid(section.blocks);
  // учитель видит ответы активного ученика: сначала того, кто в комнате
  const [selectedStudent, setSelectedStudent] = useState<number | null>(
    data.students.find((s) => s.inRoom)?.studentId ?? data.students[0]?.studentId ?? null,
  );
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [commentFor, setCommentFor] = useState<number | null>(null);
  const [commentText, setCommentText] = useState("");
  const [commentTarget, setCommentTarget] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [homeworkSaved, setHomeworkSaved] = useState<number | null>(null);
  const [showTeacherAnswers, setShowTeacherAnswers] = useState(false);
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<number | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [homeworkList, setHomeworkList] = useState<ClassHomework[]>([]);
  const [dragHomeworkId, setDragHomeworkId] = useState<number | null>(null);
  const [dragOverHomeworkId, setDragOverHomeworkId] = useState<number | null>(null);
  const [hwViewId, setHwViewId] = useState<number | null>(() => {
    const raw = new URLSearchParams(window.location.search).get("hw");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  });
  const hwViewRef = useRef<number | null>(null);
  const hwSelectTargetRef = useRef<number | null>(null);
  const hwRoomsRef = useRef<Map<number, ClassRoomData>>(new Map());
  const hwRoomPromisesRef = useRef<Map<number, Promise<ClassRoomData>>>(new Map());
  const mainRef = useRef<HTMLElement | null>(null);
  const [hwLoading, setHwLoading] = useState(false);
  const [createHwTemplateOpen, setCreateHwTemplateOpen] = useState(false);
  const [createHwBlock, setCreateHwBlock] = useState<{ block: Block; targetLessonId: number } | null>(null);
  // «Редактировать упражнение»: открываем редактор этого блока прямо в комнате,
  // а не уводим в редактор всего урока.
  const [editBlock, setEditBlock] = useState<Block | null>(null);
  const editFromUrl = useRef(false);
  // редактор упражнения переживает F5: блок лежит в ?edit=
  function openBlockEditor(b: Block) {
    editFromUrl.current = true;
    setEditBlock(b);
    const u = new URL(window.location.href);
    u.searchParams.set("edit", String(b.id));
    window.history.replaceState(null, "", u.toString());
  }
  function closeBlockEditor() {
    setEditBlock(null);
    const u = new URL(window.location.href);
    u.searchParams.delete("edit");
    window.history.replaceState(null, "", u.toString());
  }
  useEffect(() => {
    if (editFromUrl.current) return;
    const id = Number(new URLSearchParams(window.location.search).get("edit") || 0);
    if (!id) return;
    const b = data.blocks.find((x) => x.id === id);
    if (b) {
      editFromUrl.current = true;
      setEditBlock(b);
    }
  }, [data.blocks]);
  const createHwTargetRef = useRef<number | null>(null);
  const [liveDrafts, setLiveDrafts] = useState<Record<string, unknown>>({});
  const [hwHistoryRoom, setHwHistoryRoom] = useState<ClassRoomData | null>(null);
  const [tab, setTab] = useState<"lesson" | "homework">(initialTab);
  const [finish, setFinish] = useState<LessonFinishState | null>(null);
  const [finishScreen, setFinishScreen] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [ratingChoice, setRatingChoice] = useState(0);
  const [finishBusy, setFinishBusy] = useState(false);

  useEffect(() => {
    const cid = data.class?.id;
    const lid = data.lesson?.id;
    if (!cid || !lid) return;
    setFinish(null);
    setFinishScreen(false);
    const url = role === "teacher"
      ? `/api/classes/${cid}/lessons/${lid}/finish`
      : `/api/s/${token}/classes/${cid}/lessons/${lid}/finish`;
    api.get<{ finish: LessonFinishState | null }>(url).then((r) => {
      setFinish(r.finish);
    }).catch(() => {});
  }, [data.class?.id, data.lesson?.id, role, token]);

  useEffect(() => {
    if (!finishSignal) return;
    if (finishSignal.rating <= 0) {
      setFinish(null);
      setFinishScreen(false);
      return;
    }
    setFinish({ rating: finishSignal.rating, finishedAt: finishSignal.finishedAt });
  }, [finishSignal]);

  async function undoLesson() {
    const cid = data.class?.id;
    const lid = data.lesson?.id;
    if (!cid || !lid) return;
    await api.del(`/api/classes/${cid}/lessons/${lid}/finish`);
    setFinish(null);
    setFinishScreen(false);
  }

  async function completeLesson() {
    const cid = data.class?.id;
    const lid = data.lesson?.id;
    if (!cid || !lid || !ratingChoice || finishBusy) return;
    setFinishBusy(true);
    try {
      const f = await api.post<LessonFinishState>(`/api/classes/${cid}/lessons/${lid}/finish`, { rating: ratingChoice });
      setFinish(f);
      setFinishScreen(true);
      setRatingOpen(false);
    } finally {
      setFinishBusy(false);
    }
  }
  const hwForPupil =
    homeworkList.find((h) => h.id === hwViewId) ??
    homeworkList.find((h) => h.studentId === selectedStudent && h.lessonId === data.lesson?.id) ??
    homeworkList.find((h) => h.studentId === selectedStudent) ??
    homeworkList[0];
  const hwBlockIds = new Set(hwForPupil?.blockIds ?? []);
  const hwBlocks = (hwHistoryRoom?.blocks ?? (hwForPupil?.lessonId === data.lesson?.id ? data.blocks : [])).filter((b) => hwBlockIds.has(b.id));
  const hwReady = !hwForPupil || hwForPupil.lessonId === data.lesson?.id || hwHistoryRoom?.lesson?.id === hwForPupil.lessonId;
  const showHwLoading = hwLoading || !hwReady;
  useEffect(() => {
    const onDraft = (event: Event) => {
      const detail = (event as CustomEvent<{ blockId?: number; studentId?: number; answer?: unknown }>).detail;
      const sid = Number(detail?.studentId ?? 0);
      const bid = Number(detail?.blockId ?? 0);
      if (!bid) return;
      const raw = typeof detail.answer === "string" ? detail.answer.replace(/<[^>]*>/g, "").trim() : detail.answer;
      if (!raw) return; // пустой черновик не должен стирать текст
      if (role === "student") {
        if (sid === 0) setLiveDrafts((prev) => ({ ...prev, [`teacher:${bid}`]: detail.answer }));
        return;
      }
      if (!sid || sid !== selectedStudent) return;
      setLiveDrafts((prev) => ({ ...prev, [`${sid}:${bid}`]: detail.answer }));
    };
    window.addEventListener("vvlab:draft", onDraft);
    return () => window.removeEventListener("vvlab:draft", onDraft);
  }, [selectedStudent, role]);
  const liveAnswer = (blockId: number) => {
    if (role === "student") {
      // общая тетрадь: ученик сразу видит, что печатает учитель в поле ответа
      return liveDrafts[`teacher:${blockId}`];
    }
    return selectedStudent !== null ? liveDrafts[`${selectedStudent}:${blockId}`] : undefined;
  };

  useEffect(() => {
    if (role !== "teacher" || selectedStudent === null) return;
    void api.get<{ blockId: number; answer: unknown }[]>(`/api/classes/${data.class.id}/homework/drafts?studentId=${selectedStudent}`)
      .then((list) => {
        setLiveDrafts((prev) => {
          const next = { ...prev };
          for (const d of list) {
            const v = typeof d.answer === "string" ? d.answer : (d.answer as { text?: string } | null)?.text;
            if (typeof v === "string") next[`${selectedStudent}:${d.blockId}`] = v;
          }
          return next;
        });
      })
      .catch(() => {});
  }, [role, selectedStudent, data.class.id]);

  useEffect(() => {
    const onHomeworkRefresh = () => { void loadHomeworkSelection(); };
    window.addEventListener("vvlab:homework-refresh", onHomeworkRefresh);
    return () => window.removeEventListener("vvlab:homework-refresh", onHomeworkRefresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, tab, selectedStudent]);
  const selectedStudentName = data.students.find((s) => s.studentId === selectedStudent)?.name ?? "";
  const [hwSelected, setHwSelected] = useState<Set<number>>(new Set());
  const [hwBase, setHwBase] = useState<Set<number>>(new Set());
  const [hwSaved, setHwSaved] = useState(false);
  const [hwAddedOpen, setHwAddedOpen] = useState(false);
  const [studentHw, setStudentHw] = useState<ClassHomework | null>(null);
  const [studentHwNew, setStudentHwNew] = useState(false);
  const [hwMenu, setHwMenu] = useState<number | null>(null);
  const [hwTimerMin, setHwTimerMin] = useState(30);
 // модалки проверки ДЗ: подтверждение «Завершить» и «Изменить статус»
  const [hwDoneConfirm, setHwDoneConfirm] = useState<number | null>(null);
  const [hwStatusEdit, setHwStatusEdit] = useState<number | null>(null);
  const [hwSelectMode, setHwSelectMode] = useState(() => new URLSearchParams(window.location.search).get("hw") === "1"); // выбор упражнений в ДЗ
  const [hwBusy, setHwBusy] = useState(false);
  const [menuBlock, setMenuBlock] = useState<number | null>(null);
  // профиль учителя: у учителя — из кабинета, у ученика — из комнаты (data.teacher)
  const roomTeacher = (data as { teacher?: { id?: number; name?: string; brandName?: string; email?: string } }).teacher;
  const teacherInRoom = role === "teacher" || (data.class as { teacherInRoom?: boolean }).teacherInRoom === true;
  const me = teacherProfile ?? (roomTeacher
    ? { id: roomTeacher.id, brandName: roomTeacher.brandName || roomTeacher.name, email: roomTeacher.email }
    : null);
  const [usersOpen, setUsersOpen] = useState(false);
  // «Добавить учеников» прямо из комнаты (когда класс пустой)
  const [addOpen, setAddOpen] = useState(false);
  const [addCandidates, setAddCandidates] = useState<{ id: number; name: string; email?: string }[]>([]);
  const [addPicked, setAddPicked] = useState<number[]>([]);
  const [addInvite, setAddInvite] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addNote, setAddNote] = useState("");
  const [classMenuOpen, setClassMenuOpen] = useState(false);

  const [exitOpen, setExitOpen] = useState(false);
  const classMenuRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(classMenuRef, () => setClassMenuOpen(false), classMenuOpen);
  const usersRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(usersRef, () => setUsersOpen(false), usersOpen);
  // меню упражнения закрывается кликом по свободному месту
  const blockMenuRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(blockMenuRef, () => setMenuBlock(null), menuBlock !== null);
  const [tool, setTool] = useState<"chat" | "dictionary" | "timer" | null>(null);
  const [chat, setChat] = useState<ClassChatMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const dict = useDictionary(role, token, role === "teacher" ? selectedStudent : undefined);
  const [dictPopover, setDictPopover] = useState<{ word: string; x: number; y: number; blockId?: number } | null>(null);
  const [dictToast, setDictToast] = useState<{ word: string; translation: string } | null>(null);
  const [duplicateWord, setDuplicateWord] = useState<string | null>(null);
  const [allWordsOpen, setAllWordsOpen] = useState(false);
  const [trainingWords, setTrainingWords] = useState<DictWord[] | null>(null);
  const dictToastTimer = useRef<number | null>(null);
  const [timerLeft, setTimerLeft] = useState(0);
  // заготовка таймера: минуты и секунды выбирает учитель
  const [timerMin, setTimerMin] = useState(1);
  const [timerSec, setTimerSec] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  // панель таймера висит поверх комнаты и не пропадает при смене раздела
  const [timerPanelOpen, setTimerPanelOpen] = useState(false);
  const { starts: blockStarts, start: startBlockTimer } = useBlockTimers(role === "student" ? token : undefined, data.class.id);
 // idle | running | paused | finished
  const [timerState, setTimerState] = useState<"idle" | "running" | "paused" | "finished">("idle");
  const [timerTotal, setTimerTotal] = useState(0);
  const [timerPick, setTimerPick] = useState<"min" | "sec" | null>(null);
 // минуты: 1..20 по одной, дальше шаг 5 до 120
  const minuteOptions = [
    ...Array.from({ length: 20 }, (_, i) => i + 1),
    ...Array.from({ length: 20 }, (_, i) => 25 + i * 5),
  ].filter((v) => v <= 120);
  const doneSoundPlayed = useRef(false);
  const lastTimerSignal = useRef(0);

  useEffect(() => {
    if (!timerSignal) return;
    if (timerSignal.seq === lastTimerSignal.current) return;
    lastTimerSignal.current = timerSignal.seq;
    const st = (timerSignal as { state?: string }).state;
    setTimerLeft(timerSignal.seconds);
    setTimerRunning(timerSignal.running);
    if (timerSignal.running) doneSoundPlayed.current = false;
    if (st === "paused" || st === "finished" || st === "running" || st === "idle") setTimerState(st);
    if (role === "student") {
      if (st === "paused") playSound("/sounds/notification2.mp3");
      if (st === "running") playSound("/sounds/notification1.mp3");
      if (st === "finished" || st === "idle") playSound("/sounds/notification3.mp3");
    }
  }, [timerSignal]);

  useEffect(() => {
    if (!flashBlock) return;
    return showPointerFlash(flashBlock.split("#")[0], flashKind === "attention" ? "attention" : "pointer");
  }, [flashBlock, flashKind]);

  useEffect(() => {
    document.querySelectorAll(".pointer-hover").forEach((n) => n.classList.remove("pointer-hover"));
    if (!pointerMode || !hoverTarget) return;
    const el = document.querySelector(`[data-target-id="${CSS.escape(hoverTarget)}"]`);
    el?.classList.add("pointer-hover");
  }, [hoverTarget, pointerMode]);

  useEffect(() => {
    if (!pointerMode) setHoverTarget(null);
  }, [pointerMode]);

  // Escape выключает режим указки — как кнопка «Выключить указку»
  useEffect(() => {
    if (role !== "teacher") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pointerMode) setPointerMode?.(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [role, pointerMode, setPointerMode]);

  // ── где сейчас ученики ───────────────────────────────────────────────
  // «За мной» нужна только если кто-то из учеников не в том разделе/вкладке,
  // что учитель. Позиции приходят по WS и обновляются, когда ученик листает.
  const [studentPositions, setStudentPositions] = useState<
    Record<number, { sectionIndex: number; tab: string; lessonId: number }>
  >({});
  useEffect(() => {
    if (role !== "teacher" || !socket) return;
    // просим снимок позиций: сообщение с сервера могло прийти раньше подписки
    let reqTries = 0;
    const ask = () => {
      const ok = socket.send({ type: "positions" });
      if (!ok && reqTries++ < 10) window.setTimeout(ask, 250);
    };
    ask();
    const unsub = socket.on((type, msg) => {
      if (type === "position") {
        const sid = Number(msg.studentId);
        if (!sid) return;
        setStudentPositions((prev) => ({
          ...prev,
          [sid]: {
            sectionIndex: Number(msg.sectionIndex ?? 0),
            tab: String(msg.tab ?? "lesson"),
            lessonId: Number(msg.lessonId ?? 0),
          },
        }));
      } else if (type === "positions") {
        const list = Array.isArray(msg.positions) ? (msg.positions as Record<string, unknown>[]) : [];
        const next: Record<number, { sectionIndex: number; tab: string; lessonId: number }> = {};
        for (const p of list) {
          const sid = Number(p.studentId);
          if (!sid) continue;
          next[sid] = {
            sectionIndex: Number(p.sectionIndex ?? 0),
            tab: String(p.tab ?? "lesson"),
            lessonId: Number(p.lessonId ?? 0),
          };
        }
        setStudentPositions(next);
      } else if (type === "position-offline") {
        const sid = Number(msg.studentId);
        if (!sid) return;
        setStudentPositions((prev) => {
          const next = { ...prev };
          delete next[sid];
          return next;
        });
      }
    });
    return unsub;
  }, [role, socket]);

  const teacherHere =
    tab === "homework"
      ? { tab: "homework", sectionIndex: 0, lessonId: hwForPupil?.lessonId ?? 0 }
      : { tab: "lesson", sectionIndex: index, lessonId: data.lesson?.id ?? 0 };
  const knownStudents = data.students.filter((s) => studentPositions[s.studentId]);
  const studentsAway =
    role === "teacher" &&
    knownStudents.length > 0 &&
    knownStudents.some((s) => {
      const p = studentPositions[s.studentId];
      if (!p) return false;
      if (p.tab !== teacherHere.tab) return true;
      if (p.lessonId && teacherHere.lessonId && p.lessonId !== teacherHere.lessonId) return true;
      return p.tab === "homework" ? false : p.sectionIndex !== teacherHere.sectionIndex;
    });

  // «За мной» показываем только когда сам УЧИТЕЛЬ сменил экран, а ученики
  // остались на прежнем месте. Если ученик сам ушёл гулять — кнопки нет.
  const [followArmed, setFollowArmed] = useState(false);
  const firstTeacherScreen = useRef(true);
  useEffect(() => {
    if (role !== "teacher") return;
    if (firstTeacherScreen.current) {
      firstTeacherScreen.current = false;
      return;
    }
    setFollowArmed(true);
  }, [role, index, tab, data.lesson?.id, hwViewId, hwForPupil?.lessonId, hwForPupil?.id]);
  useEffect(() => {
    if (!studentsAway) setFollowArmed(false);
  }, [studentsAway]);

  // раздел сохраняем в URL: после F5 откроется тот же раздел, а не первый
  useEffect(() => {
    const u = new URL(window.location.href);
    if (tab === "lesson" && index > 0) u.searchParams.set("section", String(index));
    else u.searchParams.delete("section");
    window.history.replaceState(null, "", u.toString());
  }, [index, tab]);
  // сменили урок — начинаем с первого раздела
  const lessonRef = useRef<number | null>(data.lesson?.id ?? null);
  useEffect(() => {
    const id = data.lesson?.id ?? null;
    if (lessonRef.current === id) return;
    lessonRef.current = id;
    setIndex(0);
  }, [data.lesson?.id]);

  // ученик сообщает учителю свою позицию (для «За мной»)
  useEffect(() => {
    if (role !== "student" || !socket) return;
    let tries = 0;
    // шлём позицию только из активной вкладки: фоновая вкладка не должна
    // перебивать место, где ученик реально смотрит урок
    const sendPos = () => {
      if (document.visibilityState !== "visible") return true;
      return socket.send({ type: "position", sectionIndex: index, tab: "lesson", lessonId: data.lesson?.id ?? 0 });
    };
    sendPos();
    const retry = window.setInterval(() => {
      if (sendPos() || ++tries > 20) window.clearInterval(retry);
    }, 250);
    const heartbeat = window.setInterval(sendPos, 10000);
    const onVisible = () => { if (document.visibilityState === "visible") sendPos(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(retry);
      window.clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [role, socket, index, data.lesson?.id]);

  // Домашка в комнате: ответы/сброс/правки блоков прилетают сразу, без F5.
  // Подписка нужна потому, что вкладка ДЗ показывает room другого урока
  // (hwHistoryRoom), а не data, и общий WS-обработчик правит только data.
  useEffect(() => {
    if (role !== "teacher" || !socket) return;
    const unsub = socket.on((type, msg) => {
      if (type === "submission") {
        const blockId = Number(msg.blockId);
        const studentId = Number(msg.studentId);
        setHwHistoryRoom((prev) => {
          if (!prev || !prev.blocks.some((x) => x.id === blockId)) return prev;
          return {
            ...prev,
            submissions: mergeSubmission(prev.submissions, {
              blockId,
              studentId,
              attempt: Number(msg.attempt ?? 0),
              status: String(msg.status ?? ""),
              answer: msg.answer,
              fieldResults: msg.fieldResults as boolean[] | null | undefined,
              isTeacher: msg.isTeacher === true,
              focusField: typeof msg.focusField === "number" ? msg.focusField : null,
            }),
          };
        });
        return;
      }
      if (type === "submission-reset") {
        const blockId = Number(msg.blockId);
        setHwHistoryRoom((prev) => (prev ? { ...prev, submissions: dropSubmissions(prev.submissions, blockId) } : prev));
        return;
      }
      if (type === "comments-reset") {
        const blockId = Number(msg.blockId);
        setHwHistoryRoom((prev) => (prev ? { ...prev, comments: prev.comments.filter((c) => c.blockId !== blockId) } : prev));
        return;
      }
      if (type === "blocks" || type === "homework") {
        if (tab !== "homework" || !hwForPupil) return;
        hwRoomsRef.current.delete(hwForPupil.lessonId);
        void fetchHwRoom(hwForPupil.lessonId)
          .then((room) => { if (hwViewRef.current === hwForPupil.id) setHwHistoryRoom(room); })
          .catch(() => {});
      }
    });
    return unsub;
  }, [role, socket, tab, hwForPupil?.id, hwForPupil?.lessonId]);

  // «За мной»: учитель позвал — ученик переезжает в раздел учителя
  useEffect(() => {
    if (!followSignal) return;
    const i = Math.min(Math.max(followSignal.sectionIndex, 0), Math.max(sections.length - 1, 0));
    setFinishScreen(false);
    setIndex(i);
    const t = window.setTimeout(() => {
      document.querySelector(`[data-section-title="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followSignal]);

  function playSound(src: string) {
    try {
      const a = new Audio(src);
      a.volume = 0.9;
      a.play().catch(() => {});
    } catch {
      // звук не критичен
    }
  }

  function sendTimer(seconds: number, state: "idle" | "running" | "paused" | "finished") {
    setTimerLeft(seconds);
    setTimerState(state);
    setTimerRunning(state === "running");
    onTimer?.(seconds, state);
  }

  function setSyncedTimer(sec: number) {
    setTimerTotal(Math.max(1, sec));
    if (sec > 0) doneSoundPlayed.current = false;
    sendTimer(sec, sec > 0 ? "running" : "idle");
  }

  function pauseTimer() {
    playSound("/sounds/notification2.mp3");
    sendTimer(timerLeft, "paused");
  }

  function resumeTimer() {
    playSound("/sounds/notification1.mp3");
    sendTimer(timerLeft, "running");
  }

  function stopTimer() {
    playSound("/sounds/notification3.mp3");
    doneSoundPlayed.current = false;
    sendTimer(0, "idle");
  }

  function finishTimer() {
    playSound("/sounds/notification3.mp3");
    sendTimer(0, "finished");
  }

  function startTimer() {
    setTimerPanelOpen(true);
    const total = Math.max(1, timerMin * 60 + timerSec);
    playSound("/sounds/notification1.mp3");
    setSyncedTimer(total);
  }

  useEffect(() => {
    if (tool !== "chat") return;
    const path = role === "teacher" ? `/api/classes/${data.class.id}/chat` : `/api/s/${token}/classes/${data.class.id}/chat`;
    const loadChat = () => api.get<ClassChatMessage[]>(path).then(setChat).catch(() => {});
    loadChat();
    const id = window.setInterval(loadChat, 3000);
    return () => window.clearInterval(id);
  }, [tool, role, token, data.class.id]);

  useEffect(() => {
    if (timerState !== "running") return;
    const id = window.setInterval(() => {
      setTimerLeft((v) => {
        if (v <= 1) {
          window.setTimeout(() => finishTimer(), 0);
          return 0;
        }
        return v - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerState, timerLeft > 0]);

  async function sendChat() {
    const text = chatText.trim();
    if (!text) return;
    const path = role === "teacher" ? `/api/classes/${data.class.id}/chat` : `/api/s/${token}/classes/${data.class.id}/chat`;
    const m = await api.post<ClassChatMessage>(path, { body: text });
    setChat((prev) => [...prev, m]);
    setChatText("");
  }

  const submissions = (block: Block): Submission[] =>
    (tab === "homework" && hwHistoryRoom ? hwHistoryRoom.submissions : data.submissions).filter(
      (s) =>
        s.blockId === block.id &&
        (role === "student" || selectedStudent === null || s.studentId === selectedStudent),
    );

 // Нумерация «1.N»: номер расходуют только блоки с заголовком,
  // счётчик сбрасывается на разделе. Скрытые от ученика блоки в его ленте
  // не рендерятся — номер не расходуют; учителю блок виден — расходует.
  const taskIndex = useMemo(
    () => numberBlocks(data.blocks, { skipHidden: role === "student" }),
    [data.blocks, role],
  );

  // упражнения ДЗ как в учебнике: картинка-задание и вопросы под ней — одно упражнение
  const exercises = useMemo(() => exercisesOf(data.blocks, taskIndex), [data.blocks, taskIndex]);
  const hwSourceBlocks = hwHistoryRoom?.blocks ?? (hwForPupil?.lessonId === data.lesson?.id ? data.blocks : []);
  const hwSourceIndex = hwHistoryRoom ? numberBlocks(hwSourceBlocks) : taskIndex;
  const hwOrderIndex = new Map<number, number>((hwForPupil?.blockIds ?? []).map((id, i) => [id, i]));
  const hwGroups = exercisesOf(hwSourceBlocks, hwSourceIndex)
    .filter((ex) => ex.blocks.some((b) => hwBlockIds.has(b.id)))
    .sort((a, b) => {
      const ai = Math.min(...a.blocks.map((x) => hwOrderIndex.get(x.id) ?? Number.MAX_SAFE_INTEGER));
      const bi = Math.min(...b.blocks.map((x) => hwOrderIndex.get(x.id) ?? Number.MAX_SAFE_INTEGER));
      return ai - bi;
    });
  const hwNumberById = useMemo(() => {
    const map = new Map<number, string>();
    hwGroups.forEach((ex, i) => ex.blocks.forEach((b) => map.set(b.id, String(i + 1))));
    return map;
  }, [hwGroups]);
  const hwSelectedCount = exercises.filter((ex) => ex.blocks.some((b) => hwSelected.has(b.id))).length;
  const hwPendingCount = exercises.filter((ex) => {
    const ids = ex.blocks.map((b) => b.id);
    return ids.some((id) => hwSelected.has(id)) !== ids.some((id) => hwBase.has(id));
  }).length;

  async function submit(block: Block, answer: unknown, focus?: number) {
    const res = await api.post<{ status: string; ok?: boolean; correct?: unknown }>(
      `/api/s/${token}/blocks/${block.id}/submit`,
      focus === undefined ? { answer } : { answer, focus },
    );
    onRefresh();
    return res;
  }

  // Учитель отвечает в той же тетради, что и ученик: ответ уходит через токен
  // ученика, поэтому попытки, точки и отметки — ровно такие же, как у ученика.
  function targetStudent(studentId?: number | null) {
    if (studentId) {
      const exact = data.students.find((s) => s.studentId === studentId);
      if (exact) return exact;
    }
    return (
      data.students.find((s) => s.studentId === selectedStudent) ??
      data.students.find((s) => s.inRoom) ??
      data.students[0]
    );
  }

  async function answerAsStudentFor(
    block: Block,
    answer: unknown,
    focus?: number,
    studentId?: number | null,
  ): Promise<SubmitResult> {
    const st = targetStudent(studentId);
    if (!st) return { status: "preview" };
    const res = await api.post<{ status: string; ok?: boolean; correct?: unknown }>(
      `/api/s/${st.token}/blocks/${block.id}/submit`,
      focus === undefined ? { answer } : { answer, focus },
    );
    onRefresh();
    return res;
  }

  async function answerAsStudent(block: Block, answer: unknown, focus?: number): Promise<SubmitResult> {
    return answerAsStudentFor(block, answer, focus);
  }

  // проверка «на лету» (сопоставление/колонки) — тоже от имени ученика
  async function checkAsStudent(
    block: Block,
    answer: unknown,
    opts?: { index?: number },
    studentId?: number | null,
  ): Promise<{ ok?: boolean; fields?: boolean[]; correctColumn?: number }> {
    const st = targetStudent(studentId);
    if (!st) return {};
    return api.post(`/api/s/${st.token}/blocks/${block.id}/check`, { answer, ...opts });
  }

  async function voiceAsStudentFor(block: Block, audio: Blob, studentId?: number | null) {
    const st = targetStudent(studentId);
    if (!st) return;
    const fd = new FormData();
    fd.append("audio", audio, "voice.webm");
    await api.upload(`/api/s/${st.token}/blocks/${block.id}/voice`, fd);
    onRefresh();
  }

  async function voice(block: Block, audio: Blob) {
    const fd = new FormData();
    fd.append("audio", audio, "voice.webm");
    await api.upload(`/api/s/${token}/blocks/${block.id}/voice`, fd);
    onRefresh();
  }

  async function saveComment(block: Block) {
    if (!selectedStudent || !commentText.trim()) return;
    setCommentBusy(true);
    try {
      await api.post(`/api/classes/${data.class.id}/comments`, {
        studentId: selectedStudent,
        blockId: block.id,
        targetId: commentTarget || `block-${block.id}`,
        body: commentText.trim(),
      });
      setCommentText("");
      setCommentFor(null);
      setCommentTarget("");
      onRefresh();
    } finally {
      setCommentBusy(false);
    }
  }

  async function assignHomework(block: Block) {
    await api.post(`/api/classes/${data.class.id}/homework`, {
      lessonId: data.lesson?.id,
      blockIds: [block.id],
    });
    setHomeworkSaved(block.id);
  }

  function fetchHwRoom(lessonId: number): Promise<ClassRoomData> {
    const cached = hwRoomsRef.current.get(lessonId);
    if (cached) return Promise.resolve(cached);
    const pending = hwRoomPromisesRef.current.get(lessonId);
    if (pending) return pending;
    const req = api.get<ClassRoomData>(`/api/classes/${data.class.id}/room?lesson=${lessonId}`)
      .then((room) => {
        hwRoomsRef.current.set(lessonId, room);
        return room;
      })
      .finally(() => hwRoomPromisesRef.current.delete(lessonId));
    hwRoomPromisesRef.current.set(lessonId, req);
    return req;
  }

  async function openHomeworkTab() {
    setTab("homework");
    await loadHomeworkSelection();
  }

  async function selectHomework(h: ClassHomework) {
    const cached = hwRoomsRef.current.get(h.lessonId) ?? null;
    // Синхронно показываем уже загруженную домашку, а не лоадер и не старый экран.
    flushSync(() => {
      setTab("homework");
      hwViewRef.current = h.id;
      hwSelectTargetRef.current = h.lessonId;
      setHwViewId(h.id);
      const u = new URL(window.location.href);
      u.searchParams.set("hw", String(h.id));
      window.history.replaceState(null, "", u.toString());
      setHwHistoryRoom(cached);
      setHwLoading(!cached && h.lessonId !== data.lesson?.id);
    });
    mainRef.current?.scrollTo({ top: 0, behavior: "auto" });
    requestAnimationFrame(() => mainRef.current?.scrollTo({ top: 0, behavior: "auto" }));
    if (h.lessonId === data.lesson?.id) {
      flushSync(() => setHwLoading(false));
      return;
    }
    if (cached) return;
    try {
      const room = await fetchHwRoom(h.lessonId);
      if (hwViewRef.current === h.id) setHwHistoryRoom(room);
    } catch {
      if (hwViewRef.current === h.id) setHwHistoryRoom(null);
    } finally {
      if (hwViewRef.current === h.id) {
        setHwLoading(false);
        requestAnimationFrame(() => mainRef.current?.scrollTo({ top: 0, behavior: "auto" }));
      }
    }
  }

  async function loadHomeworkSelection() {
    if (!data.lesson) return;
    const list = await api.get<ClassHomework[]>(`/api/classes/${data.class.id}/homework`);
    setHomeworkList(list);
    const targetLesson = hwSelectTargetRef.current ?? data.lesson?.id;
    const hw = list.find(
      (h) => h.studentId === selectedStudent && h.lessonId === targetLesson,
    );
    if (hw && !new URLSearchParams(window.location.search).get("hw")) {
      const u = new URL(window.location.href);
      u.searchParams.set("hw", String(hw.id));
      window.history.replaceState(null, "", u.toString());
    }
    const own = new Set(Array.isArray(hw?.blockIds) ? hw.blockIds : []);
    setHwSelected(new Set(own));
    setHwBase(new Set(own));
    // прогреваем все домашки, чтобы переключение было мгновенным
    for (const item of list) {
      if (item.lessonId === data.lesson?.id) continue;
      void fetchHwRoom(item.lessonId).then((room) => {
        if (hwViewRef.current === item.id) {
          setHwHistoryRoom(room);
          setHwLoading(false);
        }
      }).catch(() => {});
    }
  }

  async function reorderHomework(draggedId: number, targetId: number) {
    if (!data?.class || draggedId === targetId) return;
    const visible = homeworkList.filter((h) => selectedStudent === null || h.studentId === selectedStudent);
    const ids = visible.map((h) => h.id);
    const from = ids.indexOf(draggedId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    const next = ids.slice();
    next.splice(from, 1);
    next.splice(to, 0, draggedId);
    // переставляем только видимые строки, скрытые (другие ученики) остаются на местах
    const visibleSet = new Set(ids);
    let vi = 0;
    setHomeworkList((prev) => {
      const byID = new Map(prev.map((h) => [h.id, h]));
      return prev.map((h) => (visibleSet.has(h.id) ? byID.get(next[vi++]) ?? h : h));
    });
    setDragHomeworkId(null);
    try {
      await api.put(`/api/classes/${data.class.id}/homework/order`, { ids: next });
    } catch {
      /* если сервер не сохранил — следующий poll вернёт прежний порядок */
    }
  }

  async function deleteHomework(id: number) {
    if (!window.confirm("Удалить эту домашнюю работу полностью? Ответы и проверка тоже удалятся.")) return;
    try {
      await api.del(`/api/classes/${data.class.id}/homework/${id}`);
      hwViewRef.current = null;
      setHwViewId(null);
      setHwHistoryRoom(null);
      setHwLoading(false);
      await loadHomeworkSelection();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "не удалось удалить домашнюю работу");
    }
  }

  useEffect(() => {
    if (role === "teacher" && data.lesson) {
      loadHomeworkSelection().catch(() => {});
    }
  }, [role, tab, selectedStudent, data.lesson?.id]);

  // бейдж «Новое» на вкладке ДЗ: есть сданные работы, которые учитель не открывал
  useEffect(() => {
    if (role !== "teacher" || !data.lesson) return;
    const fetchList = () =>
      api.get<ClassHomework[]>(`/api/classes/${data.class.id}/homework`)
        .then((list) => setHomeworkList(list))
        .catch(() => {});
    fetchList();
    // бейдж «Новое» на вкладке ДЗ: список держим свежим и в уроке тоже
    const timer = window.setInterval(fetchList, tab === "homework" ? 8000 : 15000);
    return () => window.clearInterval(timer);
  }, [role, tab, data.class.id, data.lesson?.id]);

  const [hwSeenTick, setHwSeenTick] = useState(0);
  useEffect(() => {
    // открытая вкладка ДЗ = работы просмотрены: бейдж «Новое» гаснет
    if (role !== "teacher" || tab !== "homework") return;
    let changed = false;
    for (const h of homeworkList) {
      if (h.status === "submitted" && !window.localStorage.getItem(`hw-seen-${h.id}`)) {
        window.localStorage.setItem(`hw-seen-${h.id}`, "1");
        changed = true;
      }
    }
    if (changed) setHwSeenTick((x) => x + 1);
  }, [role, tab, homeworkList]);
  const hwUnseen = homeworkList.some(
    (h) => h.status === "submitted" && !window.localStorage.getItem(`hw-seen-${h.id}`),
  );

  // ученик: «Новое» на вкладке ДЗ, когда учитель добавил упражнения
  useEffect(() => {
    if (role !== "student" || !token) return;
    let alive = true;
    const check = () =>
      api.get<ClassHomework[]>(`/api/s/${token}/classes/${data.class.id}/homework`)
        .then((list) => {
          if (!alive) return;
          const hw = list[0] ?? null;
          setStudentHw(hw);
          const sig = (hw?.blockIds ?? []).join(",");
          setStudentHwNew(!!hw && sig.length > 0 && window.localStorage.getItem(`hw-new-${hw.id}`) !== sig);
        })
        .catch(() => {});
    check();
    const timer = window.setInterval(check, 15000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [role, token, data.class.id]);

  // Первая выбранная домашка другого урока: сразу подгружаем её room, иначе будет вечная загрузка
  useEffect(() => {
    if (role !== "teacher" || tab !== "homework" || !hwForPupil) return;
    if (hwForPupil.lessonId === data.lesson?.id) return;
    if (hwHistoryRoom?.lesson?.id === hwForPupil.lessonId || hwLoading) return;
    if (hwViewRef.current !== hwForPupil.id) {
      hwViewRef.current = hwForPupil.id;
      setHwViewId(hwForPupil.id);
    }
    void selectHomework(hwForPupil);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, tab, hwForPupil?.id, hwHistoryRoom?.lesson?.id, hwLoading, data.lesson?.id]);

  function sendDraft(blockId: number, answer: unknown) {
    socket?.send({ type: "draft", blockId, answer, studentId: selectedStudent ?? undefined });
    if (role === "teacher" && selectedStudent !== null) {
      void api.put(`/api/classes/${data.class.id}/homework/drafts/${blockId}`, {
        studentId: selectedStudent,
        answer,
      }).catch(() => {});
    }
  }

  async function startCreateHomeworkExercise(item: CatalogItem) {
    const target = hwForPupil?.lessonId ?? data.lesson?.id;
    if (!target || selectedStudent === null) return;
    createHwTargetRef.current = target;
    const draft = defaultBlock(item.blockType, item.variant);
    const body = {
      type: draft.type,
      payload: draft.payload,
      answer: draft.answer ?? null,
      maxAttempts: draft.maxAttempts ?? 1,
      afterBlockId: 0,
      splitWithPrev: false,
    };
    let created: Block;
    try {
      created = await api.post<Block>(`/api/lessons/${target}/blocks`, { ...body, draft: true });
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось добавить упражнение — проверьте связь и попробуйте ещё раз");
      throw e;
    }
    setCreateHwTemplateOpen(false);
    setCreateHwBlock({ block: created, targetLessonId: target });
  }

  async function saveCreatedHomeworkBlock(saved: Block) {
    const target = createHwTargetRef.current ?? hwForPupil?.lessonId ?? data.lesson?.id;
    if (!target || selectedStudent === null) {
      setCreateHwBlock(null);
      return;
    }
    const prev = Array.isArray(hwForPupil?.blockIds) ? hwForPupil.blockIds : [];
    await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
      lessonId: target,
      blockIds: [...prev, saved.id],
    });
    hwRoomsRef.current.delete(target);
    setCreateHwBlock(null);
    await loadHomeworkSelection();
    try {
      const room = await fetchHwRoom(target);
      if (hwViewRef.current === hwForPupil?.id) setHwHistoryRoom(room);
    } catch {}
  }

  // после правки блока обновляем и комнату, и открытую домашнюю работу
  async function refreshAfterBlockEdit() {
    closeBlockEditor();
    onRefresh();
    if (role !== "teacher" || tab !== "homework" || !hwForPupil) return;
    hwRoomsRef.current.delete(hwForPupil.lessonId);
    await loadHomeworkSelection().catch(() => {});
    try {
      const room = await fetchHwRoom(hwForPupil.lessonId);
      if (hwViewRef.current === hwForPupil.id) setHwHistoryRoom(room);
    } catch {
      /* комнату домашки перезагрузит следующий рендер */
    }
  }

  // «Выбрать упражнение» — режим выбора упражнений ДЗ прямо в ленте урока
  function startHwSelect() {
    hwSelectTargetRef.current = hwForPupil?.lessonId ?? data.lesson?.id ?? null;
    loadHomeworkSelection().catch(() => {});
    setTab("lesson");
    setHwSelectMode(true);
    requestAnimationFrame(() => mainRef.current?.scrollTo({ top: 0, behavior: "auto" }));
  }

  // В домашку идёт всё упражнение целиком: блок с номером + продолжение без номера
  function hwExerciseIDs(blockID: number): number[] {
    const ex = exerciseOf(data.blocks, taskIndex, blockID);
    return ex ? ex.blocks.map((b) => b.id) : [blockID];
  }

  function toggleHw(blockID: number) {
    const ids = hwExerciseIDs(blockID);
    setHwSelected((prev) => {
      const next = new Set(prev);
      const has = ids.some((id) => next.has(id));
      for (const id of ids) { if (has) next.delete(id); else next.add(id); }
      return next;
    });
    setHwSaved(false);
  }

  async function materializeHomeworkBlocks(targetLessonId: number): Promise<number[]> {
    const ids = [...hwSelected];
    if (data.lesson?.id === targetLessonId) return ids;
    const out: number[] = [];
    for (const id of ids) {
      const block = data.blocks.find((b) => b.id === id);
      if (!block) {
        out.push(id);
        continue;
      }
      const copied = await api.post<Block>(`/api/blocks/${id}/copy`, { lessonId: targetLessonId });
      out.push(copied.id);
    }
    return out;
  }

  async function saveHomework() {
    if (!data.lesson || selectedStudent === null) return;
    setHwBusy(true);
    try {
      const target = hwSelectTargetRef.current ?? data.lesson.id;
      const ids = await materializeHomeworkBlocks(target);
      await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
        lessonId: target,
        blockIds: ids,
      });
      setHwSaved(true);
      await loadHomeworkSelection();
      window.setTimeout(() => setHwSaved(false), 2000);
    } finally {
      setHwBusy(false);
    }
  }

  async function setHomeworkTimer(seconds: number) {
    if (!hwForPupil) return;
    await api.put(`/api/classes/${data.class.id}/homework/${hwForPupil.id}/timer`, { seconds: Math.max(0, Math.round(seconds)) });
    onRefresh();
  }

  async function resetBlock(blockID: number) {
    await api.post(`/api/blocks/${blockID}/reset-answers`);
    setMenuBlock(null);
    // без полной перезагрузки: чистим только ответы этого упражнения
    onBlockReset?.(blockID);
  }

  async function deleteBlock(blockID: number) {
    if (!confirm("Удалить упражнение из урока?")) return;
    await api.del(`/api/blocks/${blockID}`);
    setMenuBlock(null);
    onRefresh();
  }

  function dictionaryDoubleClick(e: React.MouseEvent) {
    const el = e.target as HTMLElement;
    // в полях ввода/редакторе двойной клик — обычное выделение слова
    if (el.closest("input, textarea, select, button, a, [contenteditable='true']")) return;
    const selection = window.getSelection()?.toString().trim() ?? "";
    const m = selection.match(/[A-Za-z][A-Za-z'’-]*/);
    if (!m) return;
    const word = m[0];
    if (word.length < 1 || word.length > 80) return;
    const blockEl = el.closest("[data-target-id$='-block']") as HTMLElement | null;
    const blockId = Number((blockEl?.getAttribute("data-target-id") ?? "").match(/^ex-(\d+)-block$/)?.[1]) || undefined;
    setDictPopover({ word, x: e.clientX, y: e.clientY, blockId });
  }

  function showDictToast(word: string, translation: string) {
    setDictToast({ word, translation });
    if (dictToastTimer.current) window.clearTimeout(dictToastTimer.current);
    dictToastTimer.current = window.setTimeout(() => setDictToast(null), 3500);
  }

  async function copyBlock(blockID: number) {
    if (!data.lesson) return;
    await api.post(`/api/blocks/${blockID}/copy`, { lessonId: data.lesson.id });
    setMenuBlock(null);
    onRefresh();
  }

  async function toggleBlockHidden(block: Block) {
    await api.post(`/api/blocks/${block.id}/hidden`, { hidden: !block.hidden });
    setMenuBlock(null);
    onRefresh();
  }

  async function moveBlock(blockID: number, delta: number) {
    if (!data.lesson) return;
    const ids = data.blocks.map((b) => b.id);
    const from = ids.indexOf(blockID);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    await api.put(`/api/lessons/${data.lesson.id}/blocks/order`, { ids });
    setMenuBlock(null);
    onRefresh();
  }

  function addBlockToHomework(_blockID: number) {
  // Пункт меню включает режим выбора — галочки и нижняя панель
    setTab("lesson");
    setHwSelectMode(true);
    setMenuBlock(null);
  }

  // Добавить в ДЗ сразу весь текущий раздел урока (все упражнения раздела).
  async function addSectionToHomework(sectionIndex: number) {
    const sec = sections[sectionIndex];
    if (!data.lesson || selectedStudent === null || !sec || hwBusy) return;
    setHwBusy(true);
    try {
      const list = await api.get<ClassHomework[]>(`/api/classes/${data.class.id}/homework`);
      const hw = list.find((h) => h.studentId === selectedStudent && h.lessonId === data.lesson!.id);
      const next = new Set<number>(Array.isArray(hw?.blockIds) ? hw.blockIds : []);
      for (const ex of exercisesOf(sec.blocks, taskIndex)) {
        for (const b of ex.blocks) next.add(b.id);
      }
      await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
        lessonId: data.lesson.id,
        blockIds: [...next],
      });
      await loadHomeworkSelection();
      setHwAddedOpen(true);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "не удалось добавить раздел в домашнюю работу");
    } finally {
      setHwBusy(false);
    }
  }

  async function saveHomeworkAndOpen() {
    if (!data.lesson || selectedStudent === null) return;
    setHwBusy(true);
    try {
      const target = hwSelectTargetRef.current ?? data.lesson.id;
      const ids = await materializeHomeworkBlocks(target);
      await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
        lessonId: target,
        blockIds: ids,
      });
      setHwBase(new Set(hwSelected));
      setHwSelectMode(false);
      const hwId = hwViewRef.current ?? hwForPupil?.id;
      nav(`/t/classes/${data.class.id}/homework${hwId ? `?hw=${hwId}` : ""}`);
    } finally {
      setHwBusy(false);
    }
  }

  async function moveHomeworkExercise(blockIDs: number[], dir: -1 | 1) {
    if (!hwForPupil?.blockIds?.length) return;
    // не доверяем hwForPupil: в истории он иногда указывает на другую домашку.
    // Находим домашку по самим блокам, которые сейчас показаны.
    const owner = homeworkList.find((h) => h.studentId === selectedStudent && (h.blockIds ?? []).some((id) => blockIDs.includes(id))) ?? hwForPupil;
    const groups = hwGroups.map((ex) => ex.blocks.map((b) => b.id));
    const gi = groups.findIndex((g) => blockIDs.some((id) => g.includes(id)));
    const ti = gi + dir;
    if (gi < 0 || ti < 0 || ti >= groups.length) return;
    const current = new Set(groups[gi]);
    const target = new Set(groups[ti]);
    const order = [...owner.blockIds];
    const rest = order.filter((id) => !current.has(id));
    let anchor = -1;
    for (let i = 0; i < rest.length; i++) {
      if (target.has(rest[i])) {
        anchor = i;
        if (dir < 0) break;
      }
    }
    if (anchor < 0) return;
    const insertAt = dir < 0 ? anchor : anchor + 1;
    rest.splice(insertAt, 0, ...order.filter((id) => current.has(id)));
    await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
      lessonId: owner.lessonId,
      blockIds: rest,
    });
    setHwViewId(owner.id);
    hwSelectTargetRef.current = owner.lessonId;
    await loadHomeworkSelection();
  }

  async function removeHomeworkExercise(blockIDs: number[]) {
    if (!data.lesson || selectedStudent === null) return;
    const drop = new Set(blockIDs);
    const owner = homeworkList.find((h) => h.studentId === selectedStudent && (h.blockIds ?? []).some((id) => blockIDs.includes(id))) ?? hwForPupil;
    const next = new Set(Array.isArray(owner?.blockIds) ? owner.blockIds : []);
    for (const id of drop) next.delete(id);
    await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
      lessonId: owner?.lessonId ?? data.lesson.id,
      blockIds: [...next],
    });
    setHwSelected(next);
    setHwMenu(null);
    await loadHomeworkSelection();
  }

  async function setHomeworkBlock(blockID: number, add: boolean) {
    if (!data.lesson || selectedStudent === null) return;
    const ids = hwExerciseIDs(blockID);
    const next = new Set(Array.isArray(hwForPupil?.blockIds) ? hwForPupil.blockIds : []);
    for (const id of ids) { if (add) next.add(id); else next.delete(id); }
    await api.put(`/api/classes/${data.class.id}/homework/${selectedStudent}`, {
      lessonId: hwForPupil?.lessonId ?? data.lesson.id,
      blockIds: [...next],
    });
    setHwSelected(next);
    setHwSaved(true);
    if (add) {
      setTab("homework");
      setHwAddedOpen(true);
    }
    await loadHomeworkSelection();
    window.setTimeout(() => setHwSaved(false), 2000);
  }

  async function reviewHomework(id: number, status: "revision" | "done" | "assigned") {
    await api.post(`/api/classes/${data.class.id}/homework/${id}/review`, { status });
    window.localStorage.setItem(`hw-seen-${id}`, "1");
    setHomeworkList(await api.get<ClassHomework[]>(`/api/classes/${data.class.id}/homework`));
  }

  function answerLabel(answer: unknown): string {
    if (answer === null || answer === undefined) return "—";
    if (typeof answer === "string") return answer;
    if (Array.isArray(answer)) return answer.map((x) => answerLabel(x)).join(", ");
    if (typeof answer === "object") {
      return Object.entries(answer as Record<string, unknown>)
        .map(([k, v]) => `${k}: ${answerLabel(v)}`)
        .join("; ");
    }
    return String(answer);
  }

  if (!data.lesson) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-lg font-semibold">Урок ещё не закреплён</p>
        <p className="mt-2 text-sm text-ink-soft">
          {role === "teacher"
            ? "Закрепи урок в карточке класса — и он появится у учеников."
            : "Учитель скоро откроет урок в этом классе."}
        </p>
        {role === "teacher" && onOpenPicker && (
          <button
            onClick={onOpenPicker}
            className="mt-4 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
          >
            Выбрать урок
          </button>
        )}
      </div>
    );
  }

  const renderStudentBlock = (b: Block) => {
    const number = taskIndex.get(b.id);
    const badge = number ? (
      <span className="mb-1 inline-flex rounded bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{number}</span>
    ) : null;
    const teacherSub = submissions(b).filter((s) => s.isTeacher).at(-1);
    // Адресация та же, что у учителя: у блока есть корень ex-<id>-all и тело
    // ex-<id>-block — по ним работают указка и «Внимание на упражнение».
    const blockTarget = `ex-${b.id}-block`;
    if (!INTERACTIVE.has(b.type)) {
      return (
        <div key={b.id} id={`ex-${b.id}-all`} data-target-id={`ex-${b.id}-all`}>
          {badge}
          <div data-target-id={blockTarget}>
            <div className="rounded-card border border-hairline bg-white p-4">
              <TargetPrefix.Provider value={`ex-${b.id}`}>
                <TaskBody block={b} />
              </TargetPrefix.Provider>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div key={`${b.id}-${teacherSub?.id ?? 0}`} id={`ex-${b.id}-all`} data-target-id={`ex-${b.id}-all`}>
        {badge}
        <div data-target-id={blockTarget}>
          <TargetPrefix.Provider value={`ex-${b.id}`}>
            <TaskView
              block={b}
              submissions={submissions(b)}
              studentAnswer={liveAnswer(b.id) ?? teacherSub?.answer ?? submissions(b).at(-1)?.answer}
              teacherSubmissions={submissions(b)}
              submit={(answer, focus) => submit(b, answer, focus)}
              checkAnswer={token ? (answer, opts) => api.post(`/api/s/${token}/blocks/${b.id}/check`, { answer, ...opts }) : undefined}
              uploadVoice={(audio) => voice(b, audio)}
              onDraft={(answer) => sendDraft(b.id, answer)}
              revealCorrect
            />
          </TargetPrefix.Provider>
        </div>
      </div>
    );
  };

  // Один и тот же рендер упражнения для учителя и ученика: учитель отвечает
  // в той же «тетради», что и ученик (те же попытки, ответы и отметки), просто
  // видит правильные ответы и своё меню. Раскладка — по разметке учителя.
  const renderRoomBlock = (b: Block, opts: { hideChrome?: boolean } = {}) => {
    const hideChrome = !!opts.hideChrome;
    const isTeacher = role === "teacher";
    const isDivider = b.type === "divider";
    const target = `ex-${b.id}-all`;
    const blockTarget = `ex-${b.id}-block`;
    const number = taskIndex.get(b.id);
    const blockSubs = submissions(b);
    const card = (
      <div
        key={b.id}
        id={target}
        data-target-id={target}
        className={`scroll-mt-24 rounded-card ${isDivider ? "" : "p-1 -m-1 transition-all"} ${
          isTeacher && pointerMode ? "pointer-canvas cursor-pointer" : ""
        } ${b.hidden ? "opacity-60" : ""}`}
        onMouseDownCapture={(e) => {
          if (isTeacher && pointerMode && (e.target as HTMLElement).closest("select")) e.preventDefault();
        }}
        onMouseMove={(e) => {
          if (!isTeacher || !pointerMode) return;
          const el = (e.target as HTMLElement).closest("[data-target-id]") as HTMLElement | null;
          setHoverTarget(el?.dataset.targetId ?? null);
        }}
        onMouseLeave={() => { if (isTeacher) setHoverTarget(null); }}
        onClickCapture={(e) => {
          if (!isTeacher || !pointerMode) return;
          e.preventDefault();
          e.stopPropagation();
          const el = (e.target as HTMLElement).closest("[data-target-id]") as HTMLElement | null;
          if (el?.dataset.targetId) onPoint?.(el.dataset.targetId);
        }}
      >
        {number && !isDivider && !hideChrome && (
          <span className="mb-1 inline-flex rounded bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{number}</span>
        )}
        <div data-target-id={blockTarget}>
          {isDivider ? (
            <hr className="my-2 border-hairline" />
          ) : (
            <div className="relative rounded-card border border-hairline bg-white p-4">
              {isTeacher && (
                <>
<div className="absolute right-2 top-2 z-50" ref={menuBlock === b.id ? blockMenuRef : undefined}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuBlock((v) => (v === b.id ? null : b.id));
                          }}
                          className="rounded-lg p-1.5 text-ink-soft hover:bg-page"
                          title="Меню упражнения"
                        >
                          <MoreHorizontal size={18} />
                        </button>
                        {menuBlock === b.id && (
                          <div className="absolute right-0 top-9 z-[100] w-64 overflow-hidden rounded-xl border border-hairline bg-white py-1 text-sm shadow-2xl">
                            <button
                              onClick={() => { setMenuBlock(null); onAttention?.(blockTarget); }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <MousePointer2 size={15} /> Внимание на упражнение
                            </button>
                            <button
                              onClick={() => toggleBlockHidden(b)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <EyeOff size={15} /> {b.hidden ? "Показать ученику" : "Скрыть от ученика"}
                            </button>
                            <button
                              onClick={() => moveBlock(b.id, -1)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <ArrowUp size={15} /> Изменить положение — выше
                            </button>
                            <button
                              onClick={() => moveBlock(b.id, 1)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <ArrowDown size={15} /> Изменить положение — ниже
                            </button>
                            <button
                              onClick={() => setResetTarget(b.id)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <RotateCcw size={15} /> Сбросить ответы
                            </button>
                            <button
                              onClick={() => addBlockToHomework(b.id)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <BookOpen size={15} /> В домашнюю работу
                            </button>
                            <button
                              onClick={() => { setMenuBlock(null); openBlockEditor(b); }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <Pencil size={15} /> Редактировать упражнение
                            </button>
                            <button
                              onClick={() => copyBlock(b.id)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                            >
                              <Copy size={15} /> Копировать упражнение
                            </button>
                            <button
                              onClick={() => deleteBlock(b.id)}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50"
                            >
                              <Trash2 size={15} /> Удалить упражнение
                            </button>
                          </div>
                        )}
                      </div>
<div className="mb-2 flex items-center justify-between gap-2 pr-8">
                        {!hideChrome && role === "teacher" && taskIndex.has(b.id) && (hwSelectMode || !hwBase.has(b.id)) && (
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-white px-2.5 py-1 text-xs font-semibold text-ink-soft shadow-sm">
                            <input
                              type="checkbox"
                              checked={hwSelected.has(b.id)}
                              disabled={hwBusy || selectedStudent === null}
                              onChange={() => toggleHw(b.id)}
                            />
                            В домашку
                          </label>
                        )}
                      </div>
                </>
              )}
              <TargetPrefix.Provider value={`ex-${b.id}`}>
                {INTERACTIVE.has(b.type) ? (
                  <FieldResultsContext.Provider value={blockSubs}>
                    <FieldAttemptsContext.Provider value={b.maxAttempts ?? 3}>
                      <TaskBody
                        key={`body-${b.id}-${blockReset?.[b.id] ?? 0}`}
                        block={b}
                        submit={isTeacher ? (answer, focus) => answerAsStudentFor(b, answer, focus) : (answer, focus) => submit(b, answer, focus)}
                        checkAnswer={
                          isTeacher
                            ? (answer, opts) => checkAsStudent(b, answer, opts)
                            : token
                              ? (answer, opts) => api.post(`/api/s/${token}/blocks/${b.id}/check`, { answer, ...opts })
                              : undefined
                        }
                        uploadVoice={isTeacher ? (audio) => voiceAsStudentFor(b, audio) : (audio) => voice(b, audio)}
                        teacher={false}
                        showAnswers={isTeacher ? showTeacherAnswers : false}
                        submitAsStudent={isTeacher}
                        studentAnswer={liveAnswer(b.id) ?? blockSubs.at(-1)?.answer}
                        teacherSubmissions={blockSubs}
                        onDraft={(answer) => sendDraft(b.id, answer)}
                        revealCorrect={!isTeacher}
                      />
                    </FieldAttemptsContext.Provider>
                  </FieldResultsContext.Provider>
                ) : (
                  <TaskBody block={b} teacher={isTeacher} />
                )}
              </TargetPrefix.Provider>
            </div>
          )}
        </div>
      </div>
    );
    if (!isTeacher) {
      const limit = b.settings?.timeLimitSec ?? 0;
      if (limit > 0) {
        return (
          <BlockTimerGate seconds={limit} startedAt={blockStarts[b.id]} onStart={() => void startBlockTimer(b.id)}>
            {card}
          </BlockTimerGate>
        );
      }
      return card;
    }
    return (
      <FieldCommentsContext.Provider
                    value={{
                      get: (key) =>
                        data.comments
                          .filter((c) => c.blockId === b.id && c.targetId === key)
                          .map((c) => ({
                            id: c.id,
                            author: c.authorName || (c.authorRole === "student" ? "Ученик" : "Преподаватель"),
                            role: c.authorRole === "student" ? "student" : "teacher",
                            body: c.body,
                            audioUrl: c.audioUrl,
                            audioSeconds: c.audioSeconds,
                            createdAt: c.createdAt,
                          })),
                      save:
                        role === "teacher"
                          ? async (key, body, voice) => {
                              const target = selectedStudent ?? data.students[0]?.studentId;
                              if (!target) return;
                              await api.post(`/api/classes/${data.class.id}/comments`, {
                                studentId: target,
                                blockId: b.id,
                                targetId: key,
                                body: body ?? "",
                                audioUrl: voice?.url ?? "",
                                audioSeconds: voice?.seconds ?? 0,
                              });
                              onRefresh();
                            }
                          : async (key, body, voice) => {
                              await api.post(`/api/s/${token}/classes/${data.class.id}/comments`, {
                                blockId: b.id,
                                targetId: key,
                                body: body ?? "",
                                audioUrl: voice?.url ?? "",
                                audioSeconds: voice?.seconds ?? 0,
                              });
                              onRefresh();
                            },
                      record:
                        role === "teacher"
                          ? async (blob) => {
                              const form = new FormData();
                              form.append("file", blob, "voice.webm");
                              const res = await api.upload<{ url: string }>("/api/media", form);
                              return { url: res.url, seconds: 0 };
                            }
                          : async (blob) => {
                              const form = new FormData();
                              form.append("file", blob, "voice.webm");
                              const res = await api.upload<{ url: string }>(`/api/s/${token}/class-media`, form);
                              return { url: res.url, seconds: 0 };
                            },
                    }}
                  >
        {card}
                          </FieldCommentsContext.Provider>
    );
  };

  return (
    <div className="min-h-screen bg-page lg:flex lg:h-screen lg:flex-col lg:overflow-hidden">
      {role === "student" ? (
        <StudentRoomHeader
          data={data}
          token={token}
          tab={tab}
          timerLeft={timerLeft}
          homeworkHref={`/s/${token}/classes/${data.class.id}/homework`}
          studentHw={studentHw}
          studentHwNew={studentHwNew}
          onOpenPicker={onOpenPicker}
          onLessonClick={() => setTab("lesson")}
          onHomeworkClick={() => setStudentHwNew(false)}
        />
      ) : (
      <header className="fixed inset-x-0 top-0 z-40 border-b border-hairline bg-white">
        <div className="flex h-16 items-center px-4 sm:px-6">
          <a
            href={role === "teacher" ? "/t" : `/s/${token}`}
            title="Кабинет"
            className="flex w-[264px] shrink-0 items-center"
          >
            <img src="/images/vvlab-mark.png" alt="VVLab" className="h-[26px] w-auto" />
          </a>
          {role === "teacher" && previewMode ? (
            <>
              <button
                onClick={onBackToPicker}
                className="inline-flex items-center gap-2 rounded-[10px] bg-page px-4 py-1.5 text-sm font-semibold text-ink-soft hover:text-ink"
              >
                <ChevronLeft size={16} /> Назад
              </button>
              <div className="relative">
                <button
                  onClick={onPinLesson}
                  className="ml-2 inline-flex items-center gap-1.5 rounded-[10px] bg-[#22b7e8] px-4 py-1.5 text-sm font-bold text-white hover:bg-[#199cc7]"
                >
                  <Rocket size={15} /> Закрепить
                </button>
              </div>
            </>
          ) : (
            onOpenPicker && (
              <button
                onClick={onOpenPicker}
                className="rounded-[10px] bg-page px-5 py-1.5 text-sm font-semibold text-ink-soft hover:text-ink"
              >
                Другой урок
              </button>
            )
          )}
          <div className="relative ml-2" ref={lessonInfoRef}>
            <button
              onClick={() => setLessonInfoOpen((v) => !v)}
              title="О уроке"
              className={`grid h-8 w-8 place-items-center rounded-[8px] text-sm font-black transition ${
                lessonInfoOpen ? "bg-[#ff7a59] text-white" : "bg-[#ffe3dc] text-[#c2410c] hover:bg-[#ffd2c6]"
              }`}
            >
              {((data.lesson?.title || data.class.name).trim()[0] || "У").toUpperCase()}
            </button>
            {lessonInfoOpen && data.lesson && (
              <div className="absolute left-0 top-11 z-50 w-[320px] overflow-hidden rounded-[16px] border border-hairline bg-white p-4 shadow-2xl">
                <p className="text-[19px] font-black">Текущий урок</p>
                <div className="mt-4 flex items-center gap-3">
                  {lessonInfo?.coverUrl ? (
                    <img src={lessonInfo.coverUrl} alt="" className="h-14 w-10 rounded-[6px] object-cover ring-1 ring-black/5" />
                  ) : (
                    <span className="grid h-14 w-10 place-items-center rounded-[6px] bg-brand-soft text-sm font-black text-brand-strong">
                      {(lessonInfo?.title || data.lesson.title).trim()[0]?.toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 truncate text-[15px] font-semibold">{lessonInfo?.title || "Материал"}</span>
                </div>
                {lessonInfo?.moduleTitle && (
                  <p className="mt-4 text-[15px] text-ink-soft">Раздел {lessonInfo.moduleTitle}</p>
                )}
                <div className="mt-3 flex items-center gap-3">
                  <span className="grid h-8 w-8 place-items-center rounded-[8px] bg-[#ffe3dc] text-sm font-black text-[#c2410c]">
                    {(data.lesson.title.trim()[0] || "У").toUpperCase()}
                  </span>
                  <span className="min-w-0 truncate text-[15px] font-semibold">{data.lesson.title}</span>
                </div>
              </div>
            )}
          </div>
          <div className="ml-9 flex h-full items-stretch gap-5">
            <button
              onClick={() => nav(`/t/classes/${data.class.id}/room`)}
              className={`-mb-[1px] flex h-16 items-center border-b-2 text-[18px] font-medium transition-colors ${
                tab === "lesson" ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              Урок
            </button>
            <button
              onClick={() => {
                if (hwSelectMode || tab === "homework") {
                  setHwSelectMode(false);
                  setTab("homework");
                  void loadHomeworkSelection();
                  return;
                }
                nav(`/t/classes/${data.class.id}/homework`);
              }}
              className={`-mb-[1px] flex h-16 items-center gap-2 border-b-2 text-[18px] font-medium transition-colors ${
                tab === "homework" ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              Домашняя работа
              {hwUnseen && (
                <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">Новое</span>
              )}
            </button>
          </div>
          {timerLeft > 0 && (
            <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold tabular-nums text-amber-900">
              <Timer size={13} />
              {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, "0")}
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            {/* пользователи в классе: аватары + окно «Пользователи» */}
            {(
              <div className="relative" ref={usersRef}>
                <div className="flex items-center gap-1.5">
                  {role === "teacher" &&
                    (data.students.length === 0 ? (
                      <button
                        onClick={() => {
                          setAddOpen(true);
                          setAddNote("");
                          api
                            .get<{ id: number; name: string; email?: string }[]>("/api/students")
                            .then(setAddCandidates)
                            .catch(() => setAddCandidates([]));
                          api
                            .get<{ url: string }>(`/api/classes/${data.class.id}/invite`)
                            .then((r) => setAddInvite(r.url))
                            .catch(() => setAddInvite(""));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-[10px] bg-[#22b7e8] px-4 py-1.5 text-sm font-bold text-white hover:bg-[#199cc7]"
                      >
                        <Plus size={16} /> Добавить учеников
                      </button>
                    ) : (
                      <button
                        onClick={() => setUsersOpen((v) => !v)}
                        className="grid h-7 w-7 place-items-center rounded-full border border-hairline text-ink-soft hover:bg-page"
                        title="Добавить учеников"
                      >
                        <Plus size={14} />
                      </button>
                    ))}
                  <button onClick={() => setUsersOpen((v) => !v)} className="flex -space-x-2" title="Пользователи класса">
                    {teacherInRoom && (
                    <span className="relative z-10 grid h-9 w-9 place-items-center rounded-full border-2 border-white bg-[#e6f8fe] text-sm font-black text-[#0e7490]">
                      {(me?.brandName || me?.email || "П").trim().charAt(0).toUpperCase()}
                      <span className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full border-2 border-white bg-[#22b7e8] text-[7px] font-black text-white">
                        ★
                      </span>
                    </span>
                    )}
                    {data.students.filter((s) => s.inRoom).slice(0, 2).map((s) => (
                      <span
                        key={s.studentId}
                        className="relative grid h-9 w-9 place-items-center rounded-full border-2 border-white bg-page text-sm font-bold text-ink-soft"
                      >
                        {(s.name.trim()[0] || "У").toUpperCase()}
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${
                            s.inRoom ? "bg-emerald-500" : s.online ? "bg-sky-400" : "bg-slate-300"
                          }`}
                        />
                      </span>
                    ))}
                  </button>
                </div>
                {usersOpen && (
                  <div className="absolute right-0 top-11 z-50 w-[330px] overflow-hidden rounded-[16px] border border-hairline bg-white shadow-2xl">
                    <p className="px-4 pt-3 text-lg font-black">Пользователи</p>
                    <div className="px-4 pt-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
                        <span className="whitespace-nowrap">В классе {(teacherInRoom ? 1 : 0) + data.students.filter((s) => s.inRoom).length}</span>
                        <span className="h-px flex-1 bg-hairline" />
                      </div>
                    </div>
                    <div className="max-h-[320px] overflow-y-auto px-3 py-2">
                      {teacherInRoom && (
                      <div className="flex items-center gap-3 rounded-[10px] px-1 py-2">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#e6f8fe] text-sm font-black text-[#0e7490]">
                          {(me?.brandName || me?.email || "П").trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold">{me?.brandName || "Преподаватель"}</p>
                          <p className="flex items-center gap-2 text-xs text-ink-soft">
                            <span className="rounded bg-page px-1.5 py-0.5 font-semibold">
                              ID {me?.id ?? ""}
                            </span>
                            <span className="truncate">{me?.email}</span>
                          </p>
                        </div>
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" title="в классе" />
                      </div>
                      )}
                      {data.students.filter((s) => s.inRoom).map((s) => (
                        <div key={s.studentId} className="flex items-center gap-3 rounded-[10px] px-1 py-2">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-page text-sm font-bold text-ink-soft">
                            {(s.name.trim()[0] || "У").toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold">{s.name}</p>
                            <p className="flex items-center gap-2 text-xs text-ink-soft">
                              <span className="rounded bg-page px-1.5 py-0.5 font-semibold">ID {s.studentId}</span>
                            </p>
                          </div>
                          <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.inRoom ? "bg-emerald-500" : s.online ? "bg-sky-400" : "bg-slate-300"}`}
                            title={`${s.inRoom ? "в классе" : s.online ? "онлайн" : "не в сети"}`}
                          />
                        </div>
                      ))}
                    </div>
                    {role === "teacher" && (
                      <a
                        href={`/t/classes/${data.class.id}`}
                        className="mx-3 mb-3 grid h-10 place-items-center rounded-[10px] bg-[#57d2f7] text-sm font-bold text-white hover:bg-[#22b7e8]"
                      >
                        Посмотреть всех учеников
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

      {/* чип класса + меню */}
            <div className="relative" ref={classMenuRef}>
              <button
                onClick={() => setClassMenuOpen((v) => !v)}
                className="flex items-center gap-1 rounded-[10px] px-2 py-1.5 hover:bg-page"
                title={data.class.name}
              >
                <span className="grid h-7 w-7 place-items-center rounded-[8px] bg-[#ffe3dc] text-xs font-black text-[#c2410c]">
                  {(data.class.name.trim()[0] || "К").toUpperCase()}
                </span>
                <ChevronDown
                  size={16}
                  className={`text-ink-soft transition-transform ${classMenuOpen ? "rotate-180" : ""}`}
                />
              </button>
              {classMenuOpen && (
                <div className="absolute right-0 top-11 z-50 w-[266px] overflow-hidden rounded-[14px] border border-hairline bg-white py-2 text-sm shadow-2xl">
                  {role === "teacher" ? (
                    <>
                      <ClassMenuItem icon={<Users size={17} />} href={`/t/classes/${data.class.id}`}>
                        Ученики класса
                      </ClassMenuItem>
                      <ClassMenuItem icon={<CalendarDays size={17} />} href="/t/schedule">
                        Расписание уроков
                      </ClassMenuItem>
                      <ClassMenuItem icon={<BarChart3 size={17} />} href={`/t/classes/${data.class.id}?stats=1`}>
                        Статистика класса
                      </ClassMenuItem>
                      <div className="my-1.5 h-px bg-hairline" />
                    </>
                  ) : (
                    <>
                      <ClassMenuItem icon={<CalendarDays size={17} />} href={`/s/${token}`}>
                        Расписание уроков
                      </ClassMenuItem>
                      <div className="my-1.5 h-px bg-hairline" />
                    </>
                  )}
                  <button
                    onClick={() => {
                      setClassMenuOpen(false);
                      setExitOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left font-semibold text-ink hover:bg-page"
                  >
                    <LogOut size={17} /> Выйти из класса
                  </button>
                </div>
              )}
            </div>
            <span className="h-6 w-px bg-hairline" />
            <button
              onClick={() => setExitOpen(true)}
              title="Выйти из класса"
              className="rounded-[10px] p-2 text-ink-soft hover:bg-page"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>
      )}

      {role === "teacher" && previewMode && !previewBarHidden && (
        <div className="fixed inset-x-0 top-16 z-30 flex items-center justify-between gap-4 bg-[#22b7e8] px-6 py-2 text-[15px] font-semibold text-white">
          <span className="mx-auto truncate">
            Это режим предпросмотра. Закрепите урок в классе, чтобы начать совместное прохождение.
          </span>
          <button onClick={() => setPreviewBarHidden(true)} className="shrink-0 rounded p-1 hover:bg-white/20" title="Скрыть">
            <X size={16} />
          </button>
        </div>
      )}

      {addOpen && (
        <AddStudentDialog
          classId={data.class.id}
          onClose={() => setAddOpen(false)}
          onAdded={() => onRefresh()}
        />
      )}

      {exitOpen && (
        <div className="fixed inset-0 z-[200] grid place-items-center bg-black/30 px-4">
          <div className="w-full max-w-[420px] overflow-hidden rounded-[20px] bg-white shadow-2xl">
            <div className="flex justify-end px-3 pt-3">
              <button onClick={() => setExitOpen(false)} className="rounded-full p-1 text-ink-soft hover:bg-page" title="Закрыть">
                <X size={18} />
              </button>
            </div>
            <div className="px-8 pb-7 text-center">
              <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-gradient-to-br from-[#2f7cf6] to-[#41c2ff] text-3xl font-black text-white">
                i
              </span>
              <p className="mt-4 text-xl font-black">Выйти из класса</p>
              <p className="mt-2 text-sm text-ink-soft">Вы действительно хотите выйти из класса?</p>
              <div className="mt-6 flex items-center justify-center gap-3">
                <button
                  onClick={() => setExitOpen(false)}
                  className="rounded-[10px] bg-page px-7 py-2.5 text-sm font-bold text-ink hover:bg-hairline"
                >
                  Отмена
                </button>
                <a
                  href={role === "teacher" ? `/t/classes/${data.class.id}` : `/s/${token}`}
                  className="rounded-[10px] bg-[#57d2f7] px-8 py-2.5 text-sm font-bold text-white hover:bg-[#22b7e8]"
                >
                  Выйти
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* «Редактировать упражнение» — на месте, без ухода из комнаты */}
      {editBlock && (
        <ExerciseEditorDialog
          block={editBlock}
          onClose={closeBlockEditor}
          onSaved={() => void refreshAfterBlockEdit()}
        />
      )}

      {/* отступ под фиксированную шапку */}
      <div className={role === "teacher" && previewMode && !previewBarHidden ? "h-[104px]" : "h-16"} aria-hidden />


      {role === "teacher" && pointerMode && (
        <div className="flex items-center justify-center gap-3 bg-[#22b7e8] px-4 py-2 text-sm font-semibold text-white">
          <span>Нажмите на объект для акцентирования внимания учеников</span>
          <button
            onClick={() => setPointerMode?.(false)}
            className="rounded-full border border-white/60 bg-black/50 px-3 py-1 text-xs font-semibold text-white"
          >
            Выключить указку
          </button>
        </div>
      )}

   {/* плавающие кнопки учителя: выключить указку / «За мной» */}
      {role === "teacher" && pointerMode && (
        <button
          onClick={() => setPointerMode?.(false)}
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white shadow-xl"
        >
          Выключить указку
        </button>
      )}
      {role === "teacher" && hwPendingCount > 0 && (
        <div className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 gap-2 rounded-2xl border-2 border-[#6f7480] bg-white p-2 shadow-2xl">
          <button
            onClick={() => setHwSelected(new Set(hwBase))}
            className="min-w-[170px] rounded-xl border border-hairline bg-white px-8 py-3 text-base font-bold text-[#6f7480] hover:bg-page"
          >
            Отмена
          </button>
          <button
            onClick={saveHomeworkAndOpen}
            disabled={hwBusy || selectedStudent === null || hwPendingCount === 0}
            className="min-w-[220px] rounded-xl bg-[#22b7e8] px-8 py-3 text-base font-bold text-white hover:bg-[#199cc7] disabled:opacity-50"
          >
            В домашнюю работу
            <span className="ml-2 rounded-md bg-white/25 px-2 py-0.5">{hwPendingCount}</span>
          </button>
        </div>
      )}
      {role === "teacher" && hwSelectMode && (
        <div className="fixed bottom-4 left-1/2 z-40 flex max-w-[96vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 shadow-xl">
          <span className="whitespace-nowrap">
            Отметьте упражнения в уроке и сохраните — выбрано: {hwSelectedCount}
          </span>
          <span className="mx-1 h-4 w-px bg-amber-200" />
          {hwSaved && <span className="text-emerald-700">Сохранено</span>}
          <button
            onClick={() => void saveHomeworkAndOpen()}
            disabled={hwBusy}
            className="rounded-card bg-brand px-4 py-2 text-white hover:bg-brand-strong disabled:opacity-50"
          >
            В домашнюю работу {hwSelectedCount}
          </button>
          <button
            onClick={() => {
              setHwSelectMode(false);
              setTab("homework");
              void loadHomeworkSelection();
            }}
            className="rounded-card border border-amber-300 bg-white px-4 py-2 text-amber-900"
          >
            Отмена
          </button>
        </div>
      )}

      {role === "teacher" && followArmed && studentsAway && !pointerMode && !hwSelectMode && onFollow && (
        <button
          onClick={() => { setFollowArmed(false); onFollow(index, tab === "homework" ? "homework" : "lesson", tab === "homework" ? hwForPupil?.lessonId : data.lesson?.id); }}
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white shadow-xl hover:bg-brand-strong"
          title="Перевести всех учеников в текущий раздел"
        >
          За мной
        </button>
      )}

      <aside className="fixed left-3 top-24 z-30 hidden w-12 flex-col items-center gap-1 rounded-2xl border border-hairline bg-white p-1.5 shadow-sm lg:flex">
        {role === "teacher" && (
          <>
            <button
              onClick={() => setPointerMode?.(!pointerMode)}
              className={`grid h-9 w-9 place-items-center rounded-xl ${pointerMode ? "bg-amber-100 text-amber-800" : "text-ink-soft hover:bg-page"}`}
              title="Указка"
            >
              <MousePointer2 size={18} />
            </button>
            <button
              onClick={() => setShowTeacherAnswers((v) => !v)}
              className={`grid h-9 w-9 place-items-center rounded-xl ${showTeacherAnswers ? "bg-emerald-50 text-emerald-700" : "text-ink-soft hover:bg-page"}`}
              title={showTeacherAnswers ? "Скрыть ответы" : "Показать ответы"}
            >
              {showTeacherAnswers ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </>
        )}
        <button onClick={() => setTool("chat")} className="grid h-9 w-9 place-items-center rounded-xl text-ink-soft hover:bg-page" title="Чат"><MessageCircle size={18} /></button>
        <button onClick={() => setTool("dictionary")} className="grid h-9 w-9 place-items-center rounded-xl text-ink-soft hover:bg-page" title="Словарь"><BookOpen size={18} /></button>
        {role === "teacher" && (
          <button
            onClick={() => setTimerPanelOpen((v) => !v)}
            className={`relative grid h-9 w-9 place-items-center rounded-xl ${
              timerState === "running"
                ? "bg-[#e8f6fd] text-[#22b7e8]"
                : timerState === "paused"
                  ? "bg-[#fff6e0] text-[#d99400]"
                  : timerState === "finished"
                    ? "bg-[#eaf7e2] text-[#4caf50]"
                    : "text-ink-soft hover:bg-page"
            }`}
            title="Таймер"
          >
            <Timer size={18} />
          </button>
        )}
        <a
          href={role === "teacher" ? `/t/classes/${data.class.id}/board` : `/s/${token}/classes/${data.class.id}/board`}
          className="grid h-9 w-9 place-items-center rounded-xl text-ink-soft hover:bg-page"
          title="Доска"
        >
          <Eraser size={18} />
        </a>
      </aside>


      <div className="grid w-full gap-5 px-4 pb-5 pt-5 lg:pt-0 lg:h-[calc(100vh-64px)] lg:max-h-[calc(100vh-64px)] lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_300px] lg:overflow-hidden lg:pl-24 lg:pr-6">
        <main ref={mainRef} onDoubleClick={dictionaryDoubleClick} className="min-w-0 [--bank-top:0px] lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1">
        {finishScreen ? (
          <FinishLessonPanel
            role={role}
            title={data.lesson?.title || "Урок"}
            finish={finish}
            onStart={() => { setRatingChoice(0); setRatingOpen(true); }}
            onUndo={() => void undoLesson()}
            onBack={() => setFinishScreen(false)}
          />
        ) : (
          <>
          {tab !== "homework" && (
          <div className="mb-4 flex items-end justify-between">
            <h2
              data-section-title={index}
              data-target-id={`section-${index}`}
              data-pointer-key="section-title"
              onMouseMove={() => {
                if (role === "teacher" && pointerMode) setHoverTarget(`section-${index}`);
              }}
              onMouseLeave={() => { if (role === "teacher") setHoverTarget(null); }}
              onClick={(e) => {
                if (role === "teacher" && pointerMode) {
                  e.stopPropagation();
                  onPoint?.(`section-${index}`);
                }
              }}
              className={`text-3xl font-bold tracking-tight text-ink ${pointerMode ? "pointer-canvas cursor-pointer rounded-lg" : ""}`}
            >
              {sectionTitleFor(index)}
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-soft">{index + 1} из {sections.length}</span>
              {role === "teacher" && (
                <button
                  onClick={() => void addSectionToHomework(index)}
                  disabled={hwBusy || selectedStudent === null}
                  title={selectedStudent === null ? "Сначала выберите ученика" : "Добавить все упражнения этого раздела в домашнюю работу"}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                >
                  <BookOpen size={13} /> Весь раздел в ДЗ
                </button>
              )}
            </div>
          </div>
          )}
          {role === "teacher" && tab === "homework" && data.lesson && (
            <div className="mb-3 space-y-4">
              <div className="sticky top-0 z-[120] -mx-1 flex items-center justify-between gap-3 rounded-xl border-b border-hairline/50 bg-white px-1 py-2 shadow-sm">
                <h2 className="text-2xl font-bold">{hwHistoryRoom?.lesson?.title || hwForPupil?.lessonTitle || data.lesson.title}</h2>
                {hwForPupil && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs">
                    <span className="font-bold text-sky-700">⏳ Таймер ДЗ:</span>
                    {[10, 20, 30, 45, 60].map((m) => (
                      <button key={m} onClick={() => setHwTimerMin(m)} className={`rounded-full border px-2 py-0.5 font-semibold ${hwTimerMin === m ? "border-sky-400 bg-sky-100 text-sky-800" : "border-transparent text-ink-soft hover:bg-white"}`}>
                        {m}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={0}
                      max={240}
                      value={hwTimerMin}
                      onChange={(e) => setHwTimerMin(Number(e.target.value))}
                      className="w-16 rounded border border-hairline px-2 py-1"
                    />
                    <span className="text-ink-soft">мин</span>
                    <button onClick={() => void setHomeworkTimer(hwTimerMin * 60)} className="rounded-lg border border-hairline bg-white px-2 py-1 font-semibold hover:border-brand">
                      Включить
                    </button>
                    <button onClick={() => void setHomeworkTimer(0)} className="rounded-lg border border-hairline bg-white px-2 py-1 font-semibold hover:border-brand">
                      Отменить
                    </button>
                    <span className="text-ink-soft">
                      {hwForPupil.timerSeconds ? (hwForPupil.timerStartedAt ? "⏳ идёт" : `⏳ ${Math.round(hwForPupil.timerSeconds / 60)} мин`) : "без таймера"}
                    </span>
                  </div>
                )}
                {hwForPupil && (
                  <button
                    onClick={() => void deleteHomework(hwForPupil.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-500 hover:bg-red-50"
                  >
                    <Trash2 size={14} /> Удалить ДЗ
                  </button>
                )}
              </div>

              {hwForPupil?.status === "revision" && (
                <p className="flex items-center gap-2 rounded-card bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">
                  <RotateCcw size={16} /> Вы отправили это домашнее задание на доработку ученику
                </p>
              )}
              {hwForPupil?.status === "submitted" && (
                <p className="rounded-card bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
                  Домашнее задание выполнено и ожидает проверки учителем
                </p>
              )}
              {hwForPupil?.status === "done" && (
                <p className="rounded-card bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
                  Вы отметили эту домашнюю работу как выполненное
                </p>
              )}
              {(!hwForPupil || hwForPupil.status === "assigned") && hwGroups.length > 0 && (
                <p className="rounded-card bg-sky-50 px-4 py-3 text-sm font-semibold text-sky-900">
                  Ученик ещё не отправлял эту домашнюю работу учителю на проверку
                </p>
              )}

              {showHwLoading && (
                <p className="rounded-card border border-dashed border-hairline bg-white p-8 text-center text-sm text-ink-soft">
                  Загружаем домашнюю работу…
                </p>
              )}
              {!showHwLoading && hwGroups.map((ex, exIndex) => {
                // Раскладка как в уроке: порядок блоков и колонки — ровно то,
                // что учитель выставил в редакторе (splitWithPrev = справа).
                const rows = layoutRows(ex.blocks);
                const renderHwBlock = (b: Block) => (
                  <div
                    key={b.id}
                    data-target-id={`ex-${b.id}-block`}
                    className={`relative rounded-card border p-4 ${hwForPupil?.status === "done" ? "border-emerald-200 bg-[#e6fcf1]" : "border-hairline bg-white"} ${pointerMode ? "pointer-canvas cursor-pointer" : ""}`}
                    onClickCapture={(e) => {
                      if (!pointerMode) return;
                      const target = (e.target as HTMLElement).closest("[data-target-id]")?.getAttribute("data-target-id");
                      if (target) {
                        e.stopPropagation();
                        onPoint?.(target);
                      }
                    }}
                    onMouseMove={(e) => {
                      if (!pointerMode) return;
                      const target = (e.target as HTMLElement).closest("[data-target-id]")?.getAttribute("data-target-id");
                      if (target) setHoverTarget(target);
                    }}
                  >
                    {/* Меню на каждом блоке: из домашки можно править любой блок упражнения */}
                    <div className="absolute right-2 top-2 z-[60]">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setHwMenu((v) => (v === b.id ? null : b.id));
                        }}
                        className="rounded-lg bg-white/95 p-1.5 text-ink-soft shadow-sm hover:bg-page"
                        title="Меню упражнения"
                      >
                        <MoreHorizontal size={16} />
                      </button>
                      {hwMenu === b.id && (
                        <div className="absolute right-0 top-8 z-[100] w-64 overflow-hidden rounded-xl border border-hairline bg-white py-1 text-sm shadow-2xl">
                          <button
                            onClick={() => { setHwMenu(null); openBlockEditor(b); }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                          >
                            <Pencil size={15} /> Редактировать упражнение
                          </button>
                          <button
                            disabled={exIndex === 0}
                            onClick={() => { setHwMenu(null); void moveHomeworkExercise(ex.blocks.map((x) => x.id), -1); }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page disabled:opacity-40"
                          >
                            <ChevronUp size={15} /> Переместить выше
                          </button>
                          <button
                            disabled={exIndex >= hwGroups.length - 1}
                            onClick={() => { setHwMenu(null); void moveHomeworkExercise(ex.blocks.map((x) => x.id), 1); }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page disabled:opacity-40"
                          >
                            <ChevronDown size={15} /> Переместить ниже
                          </button>
                          <button
                            onClick={() => { setHwMenu(null); void resetBlock(b.id); }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-page"
                          >
                            <RotateCcw size={15} /> Сбросить ответы
                          </button>
                          <button
                            onClick={() => removeHomeworkExercise(ex.blocks.map((x) => x.id))}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50"
                          >
                            <Trash2 size={15} /> Убрать из домашней работы
                          </button>
                        </div>
                      )}
                    </div>
                    <TaskNumberContext.Provider value={hwNumberById.get(b.id)}>
                    <TargetPrefix.Provider value={`ex-${b.id}`}>
                      <FieldResultsContext.Provider value={submissions(b)}>
                        <FieldAttemptsContext.Provider value={b.maxAttempts ?? 3}>
                          <TaskBody
                            key={`hwbody-${b.id}-${blockReset?.[b.id] ?? 0}`}
                            block={b}
                            teacher={false}
                            showAnswers={showTeacherAnswers}
                            submitAsStudent
                            checkAnswer={(answer, opts) => checkAsStudent(b, answer, opts, hwForPupil?.studentId)}
                            submit={(answer, focus) => answerAsStudentFor(b, answer, focus, hwForPupil?.studentId)}
                            uploadVoice={(audio) => voiceAsStudentFor(b, audio, hwForPupil?.studentId)}
                            studentAnswer={liveAnswer(b.id) ?? submissions(b).at(-1)?.answer}
                            teacherSubmissions={submissions(b)}
                            onDraft={(answer) => sendDraft(b.id, answer)}
                          />
                        </FieldAttemptsContext.Provider>
                      </FieldResultsContext.Provider>
                    </TargetPrefix.Provider>
                    </TaskNumberContext.Provider>
                  </div>
                );
                return (
                  <section key={ex.key} className="relative">
                    {rows.map((row, ri) =>
                      "single" in row ? (
                        <div key={`${ex.key}-r${ri}`} className="space-y-3">{renderHwBlock(row.single)}</div>
                      ) : (
                        <div key={`${ex.key}-r${ri}`} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                          <div className="space-y-3">{renderHwBlock(row.left)}</div>
                          <div className="space-y-3">{row.right.map(renderHwBlock)}</div>
                        </div>
                      ),
                    )}
                  </section>
                );
              })}

              {!showHwLoading && hwGroups.length === 0 && (
                <div className="rounded-card border border-dashed border-hairline bg-white px-4 py-10 text-center">
                  <p className="text-sm font-semibold text-ink">Здесь пока пусто</p>
                  <p className="mt-1 text-sm text-ink-soft">По этому уроку нет добавленных упражнений для домашней работы.</p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  onClick={startHwSelect}
                  className="flex flex-col items-center gap-2 rounded-card border border-hairline bg-white px-4 py-5 text-ink-soft transition hover:border-brand hover:text-ink"
                >
                  <span className="text-xl leading-none">≡</span>
                  <span className="text-sm font-semibold">Выбрать упражнение</span>
                </button>
                <button
                  onClick={() => hwForPupil && setCreateHwTemplateOpen(true)}
                  disabled={!hwForPupil}
                  className="flex flex-col items-center gap-2 rounded-card border border-hairline bg-white px-4 py-5 text-ink-soft transition hover:border-brand hover:text-ink disabled:opacity-40"
                >
                  <span className="text-xl leading-none">✎</span>
                  <span className="text-sm font-semibold">Создать упражнение</span>
                </button>
              </div>

              {createHwTemplateOpen && (
                <TemplatePickerDialog
                  open
                  value=""
                  onPick={(item) => void startCreateHomeworkExercise(item)}
                  onClose={() => setCreateHwTemplateOpen(false)}
                />
              )}
              {createHwBlock && (
                <ExerciseEditorDialog
                  block={createHwBlock.block}
                  onClose={() => {
                    const tmp = createHwBlock.block.id;
                    setCreateHwBlock(null);
                    void api.del(`/api/blocks/${tmp}`).catch(() => {});
                  }}
                  onSaved={(saved) => void saveCreatedHomeworkBlock(saved)}
                />
              )}
              {hwForPupil?.status === "submitted" && (
                <div className="rounded-card bg-amber-50 px-6 py-6 text-center">
                  <p className="text-base font-bold text-ink">Домашняя работа ожидает проверки</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
                    Если ученик справился с этой домашней работой, завершите ее. Отправьте ее на доработку, если нашли ошибки.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      onClick={() => hwForPupil && reviewHomework(hwForPupil.id, "revision")}
                      className="rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold text-ink"
                    >
                      Отправить на доработку
                    </button>
                    <button
                      onClick={() => hwForPupil && setHwDoneConfirm(hwForPupil.id)}
                      className="rounded-card bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
                    >
                      Завершить
                    </button>
                  </div>
                </div>
              )}
              {hwForPupil?.status === "revision" && (
                <div className="rounded-card bg-red-50 px-6 py-6 text-center">
                  <p className="text-base font-bold text-ink">Домашняя работа на доработке</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
                    Вы отправили эту домашнюю работу на доработку ученику. Вы можете поставить статус завершена.
                  </p>
                  <div className="mt-4 flex justify-center">
                    <button
                      onClick={() => hwForPupil && setHwDoneConfirm(hwForPupil.id)}
                      className="rounded-card bg-sky-500 px-4 py-2 text-sm font-semibold text-white"
                    >
                      Завершить
                    </button>
                  </div>
                </div>
              )}
              {hwForPupil?.status === "done" && (
                <div className="rounded-card bg-emerald-50 px-6 py-6 text-center">
                  <p className="text-base font-bold text-ink">Домашняя работа завершена</p>
                  <div className="mt-4 flex justify-center">
                    <button
                      onClick={() => hwForPupil && setHwStatusEdit(hwForPupil.id)}
                      className="rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold text-ink"
                    >
                      Изменить статус
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <div className={role === "teacher" && tab === "homework" ? "hidden" : "space-y-3"}>
            {layoutRows(section.blocks).map((row, ri) =>
              "single" in row ? (
                <div key={`rr-${ri}`}>{renderRoomBlock(row.single)}</div>
              ) : (
                <section key={`rr-${ri}`}>
                  {/* номер задания и «В домашку» — над сплитом: обе колонки
                      начинаются на одном уровне, без ступеньки */}
                  {(() => {
                    const first = row.left;
                    const n = taskIndex.get(first.id);
                    const canHw = role === "teacher" && taskIndex.has(first.id) && (hwSelectMode || !hwBase.has(first.id));
                    if (!n && !canHw) return null;
                    return (
                      <div className="mb-2 flex items-center gap-2">
                        {n && (
                          <span className="inline-flex rounded bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">{n}</span>
                        )}
                        {canHw && (
                          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline bg-white px-2.5 py-1 text-xs font-semibold text-ink-soft shadow-sm">
                            <input
                              type="checkbox"
                              checked={hwSelected.has(first.id)}
                              disabled={hwBusy || selectedStudent === null}
                              onChange={() => toggleHw(first.id)}
                            />
                            В домашку
                          </label>
                        )}
                      </div>
                    );
                  })()}
                  <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                    <div className="space-y-3">{renderRoomBlock(row.left, { hideChrome: true })}</div>
                    <div className="min-w-0 space-y-3">{row.right.map((b) => renderRoomBlock(b, { hideChrome: true }))}</div>
                  </div>
                </section>
              ),
            )}
            {section.blocks.length === 0 && (
              <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-sm text-ink-soft">
                В этом разделе пока нет упражнений.
              </p>
            )}
          </div>
          <div className="mt-4 flex items-center justify-between">
            <button
              disabled={index === 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold disabled:opacity-40"
            >
              <ArrowLeft size={15} /> Назад
            </button>
            {tab === "lesson" && (
              <div className="flex gap-2">
                {index < sections.length - 1 ? (
                  <>
                    <button
                      onClick={() => setIndex((i) => Math.min(sections.length - 1, i + 1))}
                      className="rounded-card border border-hairline bg-white px-4 py-2 text-sm font-semibold"
                    >
                      Завершить раздел
                    </button>
                    <button
                      onClick={() => setIndex((i) => Math.min(sections.length - 1, i + 1))}
                      className="inline-flex items-center gap-1 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white"
                    >
                      Далее <ArrowRight size={15} />
                    </button>
                  </>
                ) : (
                  <button onClick={() => setFinishScreen(true)} className="rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white">
                    Завершить урок
                  </button>
                )}
              </div>
            )}
          </div>
        </>
        )}
        </main>

        <aside className="lg:mt-5 lg:self-start lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          <ClassCallPanel role={role} socket={socket ?? null} lessonId={data.lesson?.id} zoomUrl={data.zoomUrl} />
          {tab === "homework" && role === "teacher" ? (
            <div className="rounded-card border border-hairline bg-white p-3">
              <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Домашняя работа</p>
              <div className="space-y-1">
                {homeworkList
                  .filter((h) => selectedStudent === null || h.studentId === selectedStudent)
                  .map((h) => (
                    <button
                      key={h.id}
                      draggable
                      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragHomeworkId(h.id); setDragOverHomeworkId(null); }}
                      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDragOverHomeworkId(h.id); }}
                      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOverHomeworkId((v) => (v === h.id ? null : v)); }}
                      onDrop={(e) => { e.preventDefault(); if (dragHomeworkId !== null) void reorderHomework(dragHomeworkId, h.id); setDragOverHomeworkId(null); }}
                      onDragEnd={() => { setDragHomeworkId(null); setDragOverHomeworkId(null); }}
                      onClick={() => selectHomework(h)}
                      title="Перетащите, чтобы изменить порядок"
                      className={`flex w-full cursor-grab items-center gap-2 rounded-xl px-2 py-2 text-left transition-all duration-200 ease-out active:cursor-grabbing ${dragHomeworkId === h.id ? "scale-[0.97] opacity-55 shadow-inner" : dragOverHomeworkId === h.id ? "-translate-y-0.5 scale-[1.02] bg-sky-50/80 shadow-md ring-2 ring-sky-300" : ""} ${hwForPupil?.id === h.id ? "bg-brand-soft/40" : "hover:bg-page"}`}
                    >
                      <GripVertical size={14} className="shrink-0 text-ink-soft/35" />
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-sky-100 text-sm font-bold text-sky-600">
                        {(h.studentName || "?").slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[11px] font-semibold text-sky-500">
                          {h.lessonId === data.lesson?.id ? "По текущему уроку" : "По уроку"}
                        </span>
                        <span className="block truncate text-sm font-semibold">{h.lessonTitle || (h.lessonId === data.lesson?.id ? data.lesson?.title : "")}</span>
                      </span>
                      {h.timerSeconds ? <span className="shrink-0 text-lg leading-none" title="ДЗ на время">⏳</span> : h.status === "submitted" ? <span className="shrink-0 text-lg leading-none" title="Ждёт проверки">📝</span> : null}
                      {h.status === "revision" && <RotateCcw size={16} className="shrink-0 text-red-400" />}
                      {h.status === "done" && <Check size={16} className="shrink-0 text-emerald-500" />}
                    </button>
                  ))}
                {homeworkList.length === 0 && <p className="p-2 text-sm text-ink-soft">Домашних работ нет.</p>}
              </div>
            </div>
          ) : (
          <div className="rounded-card border border-hairline bg-white p-3">
            <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">Разделы</p>
            <div className="space-y-0.5">
              {sections.map((s, i) => (
                <button
                  key={`${s.title}-${i}`}
                  onClick={() => { setFinishScreen(false); setIndex(i); }}
                  className={`block w-full truncate rounded-lg px-3 py-2 text-left text-sm ${
                    i === index ? "bg-brand-soft/50 font-semibold text-brand-strong" : "hover:bg-page"
                  }`}
                >
                  {sectionTitleFor(i)}
                </button>
              ))}
            </div>
          </div>
          )}


          {tab !== "homework" && !previewMode && (role === "teacher" || (role === "student" && finish)) && (
            <button
              onClick={() => setFinishScreen(true)}
              className={`mt-3 flex w-full items-center gap-2 rounded-card border px-3 py-2.5 text-left text-sm font-semibold ${finish ? "border-sky-200 bg-sky-50 text-sky-700" : "border-hairline bg-white text-ink-soft hover:bg-page"}`}
            >
              <Flag size={16} className={finish ? "fill-sky-500 text-sky-500" : ""} />
              {role === "teacher" ? (finish ? "Урок завершён" : "Завершить урок") : "Урок завершён"}
            </button>
          )}

          {role === "teacher" && tab !== "homework" && (
            <div className="mt-3 rounded-card border border-hairline bg-white p-3">
              <p className="inline-flex items-center gap-1.5 px-1 pb-2 text-xs font-bold uppercase tracking-wide text-ink-soft">
                <Users size={14} /> Пользователи
              </p>
              <div className="space-y-1">
                {data.students.map((s) => (
                  <button
                    key={s.studentId}
                    onClick={() => setSelectedStudent(selectedStudent === s.studentId ? null : s.studentId)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${
                      selectedStudent === s.studentId ? "bg-brand-soft/40" : "hover:bg-page"
                    }`}
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        s.inRoom ? "bg-emerald-500" : s.online ? "bg-sky-400" : "bg-slate-300"
                      }`}
                    />
                    <span className="truncate">{s.name}</span>
                  </button>
                ))}
                {data.students.length === 0 && <p className="px-2 py-3 text-xs text-ink-soft">Нет учеников.</p>}
              </div>
            </div>
          )}
{(role === "teacher" ? timerPanelOpen : timerState !== "idle") && (
        <div className="fixed bottom-4 right-4 z-50 w-[336px] rounded-2xl border border-sky-200 bg-gradient-to-b from-white to-sky-50/60 p-4 shadow-2xl backdrop-blur">
          <div className="flex items-center justify-between">
            <p className="text-[24px] font-black">Таймер</p>
            {role === "teacher" && (
              <button onClick={() => setTimerPanelOpen(false)} className="rounded-full p-1 text-ink-soft/70 hover:bg-page" title="Скрыть таймер">
                <X size={18} />
              </button>
            )}
          </div>
          <div className="mt-3 border-t border-hairline" />
          {timerState === "idle" && role !== "teacher" && (
            <p className="mt-5 text-center text-sm text-ink-soft">Таймер не запущен</p>
          )}

          {timerState === "idle" && role === "teacher" && (
            <>
              <div className="mt-5 flex items-center justify-center gap-2">
                <div className="flex flex-col items-center">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setTimerPick((v) => (v === "min" ? null : "min"))}
                      className="inline-flex h-[62px] w-[92px] items-center justify-between rounded-[12px] border border-[#e6e9f0] bg-white pl-4 pr-2.5 text-[32px] font-semibold tabular-nums text-[#3f4557]"
                    >
                      {String(timerMin).padStart(2, "0")}
                      <ChevronDown
                        size={18}
                        className={`text-[#9aa2b5] transition-transform ${timerPick === "min" ? "rotate-180" : ""}`}
                      />
                    </button>
                    {timerPick === "min" && (
                      <>
                        <span className="fixed inset-0 z-10" onClick={() => setTimerPick(null)} />
                        <div className="absolute left-0 top-[66px] z-20 max-h-[240px] w-[92px] overflow-y-auto rounded-[10px] border border-[#e6e9f0] bg-white py-1 shadow-xl">
                          {minuteOptions.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                setTimerMin(opt);
                                setTimerPick(null);
                              }}
                              className="flex w-full items-center justify-between px-3 py-1.5 text-[15px] text-[#3f4557] hover:bg-[#f3f5f9]"
                            >
                              {opt}
                              {opt === timerMin && <Check size={13} className="text-[#22b7e8]" />}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <span className="mt-2 text-[13px] text-ink-soft">минут</span>
                </div>

                <span className="-mt-5 mb-5 px-1 text-[30px] font-bold leading-none text-[#3f4557]">:</span>

                <div className="flex flex-col items-center">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setTimerPick((v) => (v === "sec" ? null : "sec"))}
                      className="inline-flex h-[62px] w-[92px] items-center justify-between rounded-[12px] border border-[#e6e9f0] bg-white pl-4 pr-2.5 text-[32px] font-semibold tabular-nums text-[#3f4557]"
                    >
                      {String(timerSec).padStart(2, "0")}
                      <ChevronDown
                        size={18}
                        className={`text-[#9aa2b5] transition-transform ${timerPick === "sec" ? "rotate-180" : ""}`}
                      />
                    </button>
                    {timerPick === "sec" && (
                      <>
                        <span className="fixed inset-0 z-10" onClick={() => setTimerPick(null)} />
                        <div className="absolute right-0 top-[66px] z-20 w-[92px] rounded-[10px] border border-[#e6e9f0] bg-white py-1 shadow-xl">
                          {[0, 15, 30, 45].map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => {
                                setTimerSec(opt);
                                setTimerPick(null);
                              }}
                              className="flex w-full items-center justify-between px-3 py-1.5 text-[15px] text-[#3f4557] hover:bg-[#f3f5f9]"
                            >
                              {String(opt).padStart(2, "0")}
                              {opt === timerSec && <Check size={13} className="text-[#22b7e8]" />}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <span className="mt-2 text-[13px] text-ink-soft">секунд</span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2">
                {[30, 60, 90, 120, 150].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => {
                      setTimerMin(Math.floor(sec / 60));
                      setTimerSec(sec % 60);
                    }}
                    className="rounded-full bg-[#f3f5f9] py-1.5 text-[13px] font-semibold text-ink-soft hover:bg-[#e8ecf4]"
                  >
                    {String(Math.floor(sec / 60)).padStart(2, "0")}:{String(sec % 60).padStart(2, "0")}
                  </button>
                ))}
              </div>

              <button
                onClick={startTimer}
                className="mt-5 w-full rounded-[10px] bg-[#22b7e8] py-3 text-[15px] font-bold text-white hover:bg-[#199cc7]"
              >
                Запуск
              </button>
            </>
          )}

          {(timerState === "running" || timerState === "paused") && (
            <>
              <div className="mt-5 flex justify-center">
                <span
                  className={`grid h-[92px] w-[92px] place-items-center rounded-full text-white shadow-lg ${
                    timerState === "running"
                      ? "bg-gradient-to-br from-[#5bc7f2] to-[#2f9de0]"
                      : "bg-gradient-to-br from-[#ffcf5c] to-[#f0a500]"
                  }`}
                >
                  {timerState === "running" ? <Play size={32} className="ml-1" fill="currentColor" /> : <Pause size={30} fill="currentColor" />}
                </span>
              </div>
              <p className="mt-4 text-center text-[15px] font-semibold text-ink-soft">
                {timerState === "running" ? "Таймер запущен" : "Таймер приостановлен"}
              </p>
              <p className="mt-1 text-center text-[32px] font-semibold tabular-nums">
                {String(Math.floor(timerLeft / 60)).padStart(2, "0")}:{String(timerLeft % 60).padStart(2, "0")}
              </p>
              {role === "teacher" && (
                <div className="mt-5 flex gap-2">
                  {timerState === "running" ? (
                    <button onClick={pauseTimer} className="flex-1 rounded-[10px] bg-[#f3f5f9] py-2.5 text-[15px] font-bold text-ink hover:bg-[#e8ecf4]">
                      Пауза
                    </button>
                  ) : (
                    <button onClick={resumeTimer} className="flex-1 rounded-[10px] bg-[#22b7e8] py-2.5 text-[15px] font-bold text-white hover:bg-[#199cc7]">
                      Запуск
                    </button>
                  )}
                  <button onClick={stopTimer} className="flex-1 rounded-[10px] bg-[#f2545b] py-2.5 text-[15px] font-bold text-white hover:bg-[#e04a51]">
                    Стоп
                  </button>
                </div>
              )}
            </>
          )}

          {timerState === "finished" && (
            <>
              <div className="mt-5 flex justify-center">
                <span className="grid h-[92px] w-[92px] place-items-center rounded-full bg-gradient-to-br from-[#8bd94f] to-[#4caf50] text-white shadow-lg">
                  <Check size={36} strokeWidth={3} />
                </span>
              </div>
              <p className="mt-4 text-center text-[15px] font-semibold text-ink-soft">Таймер окончен</p>
              <p className="mt-1 text-center text-[32px] font-semibold tabular-nums">
                {String(Math.floor(timerLeft / 60)).padStart(2, "0")}:{String(timerLeft % 60).padStart(2, "0")}
              </p>
              {role === "teacher" && (
                <button
                  onClick={() => {
                    setTool(null);
                    sendTimer(0, "idle");
                  }}
                  className="mt-5 w-full rounded-[10px] bg-[#7fd3f7] py-3 text-[15px] font-bold text-white hover:bg-[#62c6f0]"
                >
                  Хорошо
                </button>
              )}
            </>
          )}
        </div>
        )}

        </aside>
      </div>

      {tool === "dictionary" && (
        <DictionaryPanel
          dict={dict}
          onClose={() => setTool(null)}
          onAdded={showDictToast}
          onDuplicate={setDuplicateWord}
          onAll={() => setAllWordsOpen(true)}
          onTrain={(wordsToTrain) => setTrainingWords(wordsToTrain)}
        />
      )}
      {tool && tool !== "timer" && tool !== "dictionary" && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={() => setTool(null)}>
          <div
            className="flex h-full w-full max-w-sm flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
              <h3 className="font-bold">
                {tool === "chat" ? "Чат класса" : tool === "dictionary" ? "Словарь" : "Таймер"}
              </h3>
              <button onClick={() => setTool(null)} className="rounded p-1 hover:bg-page"><X size={18} /></button>
            </div>

            {tool === "chat" && (
              <>
                <div className="flex-1 space-y-2 overflow-auto p-4">
                  {chat.map((m) => (
                    <div key={m.id} className={`flex ${m.role === "teacher" ? "justify-start" : "justify-end"}`}>
                      <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                        m.role === "teacher" ? "bg-page" : "bg-brand-soft/60"
                      }`}>
                        <p className="mb-0.5 text-[11px] font-semibold text-ink-soft">{m.author}</p>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    </div>
                  ))}
                  {chat.length === 0 && <p className="text-center text-sm text-ink-soft">Сообщений пока нет.</p>}
                </div>
                <div className="flex gap-2 border-t border-hairline p-3">
                  <input
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") sendChat(); }}
                    placeholder="Сообщение…"
                    className="min-w-0 flex-1 rounded-full border border-hairline px-3 py-2 text-sm"
                  />
                  <button onClick={sendChat} className="rounded-full bg-brand p-2 text-white"><Send size={16} /></button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {hwDoneConfirm !== null && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/30 p-4" onClick={() => setHwDoneConfirm(null)}>
          <div className="w-full max-w-[560px] rounded-[22px] bg-white px-10 py-9 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <span className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-gradient-to-br from-[#2f7cf6] to-[#41c2ff] text-5xl font-black text-white shadow-lg">!</span>
            <h3 className="mt-6 text-[30px] font-black leading-tight">Завершение<br />домашней работы</h3>
            <p className="mx-auto mt-4 max-w-md text-[17px] leading-6 text-ink-soft">Отметить все упражнения как выполненные и завершить домашнюю работу?</p>
            <div className="mt-7 flex gap-4">
              <button onClick={() => setHwDoneConfirm(null)} className="flex-1 rounded-[12px] bg-page px-6 py-3 text-[17px] font-bold text-ink-soft hover:bg-hairline">Отмена</button>
              <button
                onClick={async () => {
                  const id = hwDoneConfirm;
                  setHwDoneConfirm(null);
                  if (id !== null) await reviewHomework(id, "done");
                }}
                className="flex-1 rounded-[12px] bg-[#57d2f7] px-6 py-3 text-[17px] font-bold text-white hover:bg-[#22b7e8]"
              >
                Завершить
              </button>
            </div>
          </div>
        </div>
      )}
      {hwStatusEdit !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setHwStatusEdit(null)}>
          <div className="w-full max-w-sm rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold">Изменение статуса дом. работы</h3>
            <p className="mt-2 text-sm text-ink-soft">Выберите новый статус для этой домашней работы.</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button onClick={() => setHwStatusEdit(null)} className="rounded-card border border-hairline px-4 py-2 text-sm font-semibold">Отмена</button>
              <button
                onClick={async () => {
                  const id = hwStatusEdit;
                  setHwStatusEdit(null);
                  if (id !== null) await reviewHomework(id, "assigned");
                }}
                className="rounded-card border border-hairline px-4 py-2 text-sm font-semibold"
              >
                Не выполнено
              </button>
              <button
                onClick={async () => {
                  const id = hwStatusEdit;
                  setHwStatusEdit(null);
                  if (id !== null) await reviewHomework(id, "revision");
                }}
                className="rounded-card bg-red-600 px-4 py-2 text-sm font-semibold text-white"
              >
                На доработку
              </button>
            </div>
          </div>
        </div>
      )}
      {dictPopover && (
        <DictPopover
          word={dictPopover.word}
          x={dictPopover.x}
          y={dictPopover.y}
          dict={dict}
          onClose={() => setDictPopover(null)}
          onAdded={showDictToast}
          onDuplicate={setDuplicateWord}
          onOpenDictionary={() => setTool("dictionary")}
          onEdit={role === "teacher" && dictPopover.blockId
            ? () => {
                const b = data.blocks.find((x) => x.id === dictPopover.blockId) ?? hwBlocks.find((x) => x.id === dictPopover.blockId);
                if (b) openBlockEditor(b);
              }
            : undefined}
        />
      )}
      {allWordsOpen && (
        <AllWordsDialog
          words={dict.words}
          dict={dict}
          onClose={() => setAllWordsOpen(false)}
          onTrain={(wordsToTrain) => { setAllWordsOpen(false); setTrainingWords(wordsToTrain); }}
          onAdded={showDictToast}
          onDuplicate={setDuplicateWord}
        />
      )}
      {trainingWords && (
        <WordTrainingDialog words={trainingWords} dict={dict} onClose={() => setTrainingWords(null)} />
      )}
      {dictToast && <DictionaryToast word={dictToast.word} translation={dictToast.translation} />}
      {duplicateWord && (
        <DuplicateWordDialog word={duplicateWord} teacher={role === "teacher"} onClose={() => setDuplicateWord(null)} />
      )}

      {hwAddedOpen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/30 p-4" onClick={() => setHwAddedOpen(false)}>
          <div className="w-full max-w-md rounded-[22px] bg-white p-8 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <span className="mx-auto grid h-24 w-24 place-items-center rounded-full bg-gradient-to-br from-[#8bd94f] to-[#4caf50] text-white shadow-lg">
              <Check size={44} strokeWidth={3} />
            </span>
            <h3 className="mt-5 text-2xl font-black">Упражнения добавлены</h3>
            <p className="mt-2 text-sm text-ink-soft">Упражнения для домашней работы уже доступны в разделе «Домашняя работа»</p>
            <button
              onClick={() => setHwAddedOpen(false)}
              className="mt-5 w-full rounded-[10px] bg-[#7fd3f7] py-3 text-[15px] font-bold text-white hover:bg-[#62c6f0]"
            >
              Ок
            </button>
          </div>
        </div>
      )}
      <ConfirmReset
        open={resetTarget !== null}
        busy={resetBusy}
        onCancel={() => setResetTarget(null)}
        onConfirm={async () => {
          if (resetTarget === null) return;
          setResetBusy(true);
          try {
            await resetBlock(resetTarget);
            setResetTarget(null);
          } catch {
            window.alert("Не удалось сбросить ответы");
          } finally {
            setResetBusy(false);
          }
        }}
      />
      {homeworkOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setHomeworkOpen(false)}>
          <div className="w-full max-w-lg rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-bold">Домашние работы</h3>
              <button onClick={() => setHomeworkOpen(false)} className="rounded p-1 hover:bg-page"><X size={18} /></button>
            </div>
            <div className="max-h-96 divide-y divide-hairline overflow-auto">
              {homeworkList.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{h.studentName}</p>
                    <p className="text-xs text-ink-soft">
                      {Array.isArray(h.blockIds) ? h.blockIds.length : 0} упражнений · {hwLabel(h.status)}
                    </p>
                  </div>
                  {h.status === "submitted" && (
                    <div className="flex gap-2">
                      <button onClick={() => reviewHomework(h.id, "revision")} className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">На доработку</button>
                      <button onClick={() => reviewHomework(h.id, "done")} className="rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">Завершить</button>
                    </div>
                  )}
                </div>
              ))}
              {homeworkList.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">ДЗ пока нет.</p>}
            </div>
          </div>
        </div>
      )}

      {ratingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4" onClick={() => setRatingOpen(false)}>
          <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-2xl font-bold">Поставьте оценку</h3>
              <button onClick={() => setRatingOpen(false)} className="rounded p-1 text-ink-soft hover:bg-page"><X size={22} /></button>
            </div>
            <div className="flex items-end justify-center gap-10">
              {FINISH_RATINGS.map((r) => (
                <button
                  key={r.value}
                  onClick={() => setRatingChoice(r.value)}
                  className={`flex flex-col items-center gap-2 rounded-xl p-2 ${ratingChoice === r.value ? "bg-brand-soft/40 ring-2 ring-brand" : "opacity-45 hover:opacity-100"}`}
                >
                  <span className="text-6xl">{r.emoji}</span>
                  <span className="text-sm font-semibold">{r.label}</span>
                </button>
              ))}
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setRatingOpen(false)} className="flex-1 rounded-lg bg-page px-4 py-2.5 text-sm font-semibold">Отмена</button>
              <button
                disabled={!ratingChoice || finishBusy}
                onClick={() => void completeLesson()}
                className="flex-1 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                Оценить
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Короткое название упражнения для списка домашней работы.
function hwBlockTitle(b: Block): string {
  const heading = String((b.payload as { heading?: string })?.heading || "").trim();
  if (heading) return heading;
  const body = String((b.payload as { body?: string })?.body || "").trim();
  if (body) return body.slice(0, 60);
  const text = String((b.payload as { text?: string })?.text || "").trim();
  if (text) return text.slice(0, 60);
  return b.type;
}

function hwLabel(status: ClassHomework["status"]) {
  switch (status) {
    case "assigned": return "не выполнено";
    case "submitted": return "ожидает проверки";
    case "revision": return "на доработку";
    case "done": return "выполнено";
  }
}

// реэкспорт для страниц: подсказки учителю включаются на уровне комнаты
export { TeacherHintContext } from "../student/TaskViews";