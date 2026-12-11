// Комната урока:
// центральная карточка с заголовком секции, лентой упражнений и пагинатором
// внизу; справа панель «Секции»: список с точками, «Добавить секцию» с плюсиком
// и «Упражнения для ДЗ» — переход на отдельную поверхность (?workbook=1).
import { Dispatch, RefObject, SetStateAction, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../api";
import { useOutsideClick } from "../../lib/useOutsideClick";
import type { Block, Class, Lesson, LessonWithCourse } from "../../types";
import LessonSettingsModal from "../../components/teacher/LessonSettingsModal";
import SortableList from "../../components/SortableList";
import InlineEdit from "../../components/InlineEdit";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  House,
  LayoutPanelLeft,
  Pencil,
  Pin,
  Plus,
  Rocket,
  Settings as SettingsIcon,
  Sparkles,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import BlockCard from "../../components/blocks/BlockCard";
import ExerciseEditorDialog from "../../components/blocks/ExerciseEditorDialog";
import CopyMoveDialog from "../../components/blocks/CopyMoveDialog";
import { TemplatePickerDialog } from "../../components/blocks/TemplatePicker";
import { defaultBlock } from "../../components/blocks/payloads";
import type { CatalogItem } from "../../components/blocks/catalog";
import { numberBlocks } from "../../lib/numbering";
import { sectionTitle } from "../../components/blocks/payloads";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

const HW_HINT = "Здесь готовят упражнения для домашнего задания этого урока. Ученик увидит их только после того, как вы назначите их в домашку.";

const AI_TYPE_LABELS: Record<string, string> = {
  test: "Тест",
  true_false: "Правда/ложь",
  cloze: "Пропуски",
  word_bank: "Банк слов",
  sentence: "Составь предложение",
  match_words: "Соответствия",
  columns: "Колонки",
  text_order: "Порядок",
  unscramble: "Собрать слово",
  essay: "Сочинение",
  wordlist: "Словарь",
  open: "Открытый ответ",
  voice: "Аудиоответ",
};

const TASK_TYPES = new Set([
  "test", "true_false", "cloze", "word_bank", "sentence", "text_order", "match_words", "columns",
  "unscramble", "drag_word_image", "enter_word_image", "select_word_image", "essay", "voice",
]);
const TEACHER_PROMPT_TYPES = new Set(["image_stack", "carousel", "article", "text", "gif"]);
const TEACHER_QUESTION_TYPES = new Set(["test", "true_false", "select_word_image", "enter_word_image", "drag_word_image", "essay", "voice"]);
const SPLIT_LEFT_TYPES = new Set([...TEACHER_PROMPT_TYPES, "essay"]);
type TeacherBlockGroup = { prompts: Block[]; questions: Block[] } | { single: Block };
function teacherBlockGroups(blocks: Block[]): TeacherBlockGroup[] {
  const out: TeacherBlockGroup[] = [];
  let i = 0;
  while (i < blocks.length) {
    const left = blocks[i];
    const next = blocks[i + 1];
    if (!sectionTitle(left) && next && !sectionTitle(next) && next.splitWithPrev) {
      const questions: Block[] = [next];
      let j = i + 2;
      while (j < blocks.length && !sectionTitle(blocks[j]) && blocks[j].splitWithPrev) {
        questions.push(blocks[j]);
        j++;
      }
      out.push({ prompts: [left], questions });
      i = j;
      continue;
    }
    out.push({ single: left });
    i++;
  }
  return out;
}
export default function LessonEditor() {
  const { id } = useParams();
  const [lesson, setLesson] = useState<LessonWithCourse | null>(null);
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<LessonWithCourse>(`/api/courses/lessons/${id}`).then(setLesson).catch((e) => setError(e.message));
    api.get<Block[]>(`/api/lessons/${id}/blocks`).then(setBlocks).catch((e) => setError(e.message));
  }, [id]);

  if (lesson === null || blocks === null) {
    return <p className="text-ink-soft">{error || "Загружаем…"}</p>;
  }
  return (
    <LessonView
      lesson={lesson}
      setLesson={setLesson}
      blocks={blocks}
      setBlocks={setBlocks}
      lessonID={Number(id)}
      setError={setError}
    />
  );
}

// какая секция и в каком месте переименовывается: заголовок в центре или строка в панели
type Rename = { at: "head" | "side"; section: number } | null;

function LessonView({
  lesson,
  setLesson,
  blocks,
  setBlocks,
  lessonID,
  setError,
}: {
  lesson: LessonWithCourse;
  setLesson: (l: LessonWithCourse) => void;
  blocks: Block[];
  setBlocks: Dispatch<SetStateAction<Block[] | null>>;
  lessonID: number;
  setError: (s: string) => void;
}) {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  // открытый редактор упражнения переживает F5: id блока лежит в ?edit=
  const editingBlockId = Number(params.get("edit") ?? 0) || null;
  const markEditorOpen = (blockID: number) => {
    const next = new URLSearchParams(params);
    next.set("edit", String(blockID));
    setParams(next, { replace: true });
  };
  const markEditorClosed = () => {
    if (!params.get("edit")) return;
    const next = new URLSearchParams(params);
    next.delete("edit");
    setParams(next, { replace: true });
  };
  const workbook = params.get("workbook") === "1";
  const initialSection = Math.max(0, Number(params.get("section") ?? 0) || 0);
  const [sectionIdx, setSectionIdx] = useState(initialSection);
  const [pinOpen, setPinOpen] = useState(false);
  const [pinClasses, setPinClasses] = useState<Class[]>([]);
  const [pinMsg, setPinMsg] = useState("");
  const [renaming, setRenaming] = useState<Rename>(null);
  // массовый выбор упражнений для копирования/переноса
  const [selectMode, setSelectMode] = useState<"copy" | "move" | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [cmOpen, setCmOpen] = useState(false);
  const [doneMode, setDoneMode] = useState<"copy" | "move" | null>(null);
  // «+» между упражнениями открывает выбор шаблона
  const [pendingAdd, setPendingAdd] = useState<number | null>(null);
  const [newBlockId, setNewBlockId] = useState<number | null>(null);
  const [pendingCreate, setPendingCreate] = useState<{ block: Block; after: number } | null>(null);
  const [addSplit, setAddSplit] = useState(false);
  const [addAfter, setAddAfter] = useState<number | null>(null);
  // верные ответы скрыты по умолчанию, показываются кнопкой «Показать все ответы»
  const showAnswers = false;
  const layoutMode = "student" as const;
  const [previewNotice, setPreviewNotice] = useState(true);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiLevel, setAiLevel] = useState("B1");
  const [aiCount, setAiCount] = useState(5);
  const [aiTypes, setAiTypes] = useState<string[]>(["test", "cloze", "word_bank", "match_words", "text_order"]);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiItems, setAiItems] = useState<{ type: string; payload: unknown; answer: unknown; score?: number; feedback?: string }[]>([]);
  const [aiSelected, setAiSelected] = useState<Set<number>>(new Set());
  const [infoOpen, setInfoOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const infoRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(infoRef, () => setInfoOpen(false), infoOpen);
  const [courseInfo, setCourseInfo] = useState<{ title: string; coverUrl?: string; moduleTitle?: string } | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<{ title: string; coverUrl?: string; modules: { title: string; lessons: { id: number }[] }[] }>(
        `/api/courses/${lesson.courseId}`,
      )
      .then((tree) => {
        if (!alive) return;
        const mod = (tree.modules ?? []).find((m) => (m.lessons ?? []).some((l) => l.id === lessonID));
        setCourseInfo({ title: tree.title, coverUrl: tree.coverUrl, moduleTitle: mod?.title });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [lesson.courseId, lessonID]);

  const lessonBlocks = blocks.filter((b) => !b.workbook);
  const wbBlocks = blocks.filter((b) => b.workbook);
  const sections = splitSections(lessonBlocks);
  const idx = Math.min(sectionIdx, sections.length - 1);
  const cur = sections[idx];

  function goSection(i: number) {
    setSectionIdx(i);
    const next = new URLSearchParams(params);
    next.set("section", String(i));
    setParams(next, { replace: true });
  }

  function openSection(i: number) {
    setSectionIdx(i);
    const next = new URLSearchParams(params);
    next.set("section", String(i));
    setParams(next, { replace: true });
    if (workbook) nav(`/t/lessons/${lessonID}`);
  }

 // новая секция = заголовок-блок в конце урока.
  // Секция хранится в text-блоке с body «— Название —»: бэкенд валидирует
  // только канонический payload text (heading/body), а не служебный text.
  async function addSection() {
    const b = await api.post<Block>(`/api/lessons/${lessonID}/blocks`, {
      type: "text",
      payload: { heading: "", body: `— Секция ${sections.length + 1} —` },
      answer: null,
      maxAttempts: 1,
    });
    setBlocks((prev) => [...(prev ?? []), b]);
    goSection(sections.length);
  }

  async function renameSection(i: number, title: string) {
    const sc = sections[i];
    const name = title.trim();
    setRenaming(null);
    if (!name || name === sc.title) return;
    const body = `— ${name} —`;
    try {
      if (sc.marker) {
        const upd = await api.patch<Block>(`/api/blocks/${sc.marker.id}`, {
          type: "text",
          payload: { heading: "", body },
          answer: null,
          maxAttempts: sc.marker.maxAttempts,
        });
        setBlocks((prev) => prev?.map((x) => (x.id === upd.id ? upd : x)) ?? null);
      } else {
        // виртуальная первая секция: создаём ей заголовок-блок в начале урока
        const b = await api.post<Block>(`/api/lessons/${lessonID}/blocks`, {
          type: "text",
          payload: { heading: "", body },
          answer: null,
          maxAttempts: 1,
          afterBlockId: 0,
        });
        setBlocks((prev) => [b, ...(prev ?? [])]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось переименовать секцию");
    }
  }

  async function deleteSection(i: number) {
    const sc = sections[i];
    if (!sc.marker) return;
    if (!window.confirm(`Удалить секцию «${sc.title}»? Упражнения останутся и перейдут в предыдущую секцию.`)) return;
    try {
      await api.del(`/api/blocks/${sc.marker.id}`);
      setBlocks((prev) => prev?.filter((x) => x.id !== sc.marker!.id) ?? null);
      setSectionIdx(Math.max(0, i - 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось удалить секцию");
    }
  }

  // перетаскивание секций в панели: пересобираем порядок блоков урока
  async function sectionsOrder(ids: string[]) {
    const seq: Block[] = [];
    for (const key of ids) {
      const sc = sections.find((s) => sectionKey(s) === key);
      if (!sc) continue;
      if (sc.marker) seq.push(sc.marker);
      seq.push(...sc.blocks);
    }
    setBlocks(seq.concat(wbBlocks));
    await api.put(`/api/lessons/${lessonID}/blocks/order`, { ids: seq.map((b) => b.id) });
  }

  // порядок упражнений внутри текущей секции/тетради
  async function order(ids: string[]) {
    const byID = new Map(blocks.map((b) => [String(b.id), b]));
    const moved = ids.map((n) => byID.get(n)!);
    if (workbook) {
      setBlocks(lessonBlocks.concat(moved));
      await api.put(`/api/lessons/${lessonID}/blocks/order`, { ids: moved.map((b) => b.id) });
      return;
    }
    const rebuilt = sections.map((s, i) => (i === idx ? { ...s, blocks: moved } : s));
    const seq: Block[] = [];
    rebuilt.forEach((s) => {
      if (s.marker) seq.push(s.marker);
      seq.push(...s.blocks);
    });
    setBlocks(seq.concat(wbBlocks));
    await api.put(`/api/lessons/${lessonID}/blocks/order`, { ids: seq.map((b) => b.id) });
  }

  function startSelect(mode: "copy" | "move", blockID: number) {
    setSelectMode(mode);
    setSelected(new Set([blockID]));
  }

  function toggleSelect(blockID: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(blockID)) next.delete(blockID);
      else next.add(blockID);
      return next;
    });
  }

  async function doCopyMove(sel: { lessonId: number; afterBlockId: number; workbook: boolean }) {
    const ids = (blocks ?? []).filter((b) => selected.has(b.id)).map((b) => b.id);
    const mode = selectMode;
    for (const id of ids) {
      await api.post(`/api/blocks/${id}/${mode === "move" ? "move" : "copy"}`, sel);
    }
    setCmOpen(false);
    setSelectMode(null);
    setSelected(new Set());
    if (mode === "move") {
      setBlocks((prev) => prev?.filter((b) => !ids.includes(b.id)) ?? null);
    } else {
      setBlocks(await api.get<Block[]>(`/api/lessons/${lessonID}/blocks`));
    }
    setDoneMode(mode ?? "copy");
  }

  function inExistingSplit(after: number): boolean {
    const idx = shown.findIndex((b) => b.id === after);
    if (idx < 0) return false;
    return !!shown[idx].splitWithPrev || !!shown[idx + 1]?.splitWithPrev;
  }

  function openAddAfter(after: number) {
    const anchorBlock = shown.find((b) => b.id === after);
    const canSplit = !!anchorBlock && !sectionTitle(anchorBlock) && anchorBlock.type !== "divider" && !inExistingSplit(after);
    if (canSplit) {
      setPendingAdd(after);
      return;
    }
    setAddSplit(false);
    setAddAfter(after);
  }

  async function addTemplateAt(item: CatalogItem) {
    const draft = defaultBlock(item.blockType, item.variant);
    const after = addAfter ?? 0;
    const body = {
      type: draft.type,
      payload: draft.payload,
      answer: draft.answer ?? null,
      maxAttempts: draft.maxAttempts ?? 1,
      afterBlockId: after,
      splitWithPrev: addSplit,
    };
    let created: Block;
    try {
      // сразу черновик: не делаем заведомо падающий запрос и лишний круг к серверу
      created = await api.post<Block>(`/api/lessons/${lessonID}/blocks`, { ...body, draft: true });
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Не удалось добавить упражнение — проверьте связь и попробуйте ещё раз");
      throw e;
    }
    setAddAfter(null);
    setAddSplit(false);
    // F5 во время заполнения вернёт в этот же редактор (блок уже существует)
    markEditorOpen(created.id);
    setPendingCreate({ block: created, after });
    return created;
  }

  function toggleAiType(t: string) {
    setAiTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  }

  async function generateAiPackage() {
    if (!aiTopic.trim()) { setAiError("Напишите тему"); return; }
    setAiBusy(true);
    setAiError("");
    setAiItems([]);
    try {
      const res = await api.post<{ items: { type: string; payload: unknown; answer: unknown; score?: number; feedback?: string }[]; failed: number }>(
        "/api/ai/generate-package",
        { topic: aiTopic.trim(), level: aiLevel, count: aiCount, types: aiTypes },
      );
      setAiItems(res.items);
      setAiSelected(new Set(res.items.map((_, i) => i)));
      if (res.failed > 0) setAiError(`Часть упражнений не сгенерировалась (пропущено: ${res.failed})`);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "не удалось сгенерировать пакет");
    } finally {
      setAiBusy(false);
    }
  }

  async function regenerateAiItem(index: number) {
    const item = aiItems[index];
    if (!item) return;
    setAiBusy(true);
    setAiError("");
    try {
      const res = await api.post<{ type: string; payload: unknown; answer: unknown }>("/api/ai/generate", {
        type: item.type,
        topic: aiTopic.trim(),
        level: aiLevel,
      });
      setAiItems((prev) => prev.map((x, i) => (i === index ? { ...x, type: res.type, payload: res.payload, answer: res.answer } : x)));
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "не удалось перегенерировать");
    } finally {
      setAiBusy(false);
    }
  }

  async function addAiPackage() {
    if (!blocks) return;
    const chosen = aiItems.filter((_, i) => aiSelected.has(i));
    if (chosen.length === 0) { setAiError("Выберите хотя бы одно упражнение"); return; }
    setAiBusy(true);
    setAiError("");
    try {
      let after = afterID;
      for (const item of chosen) {
        const created = await api.post<Block>(`/api/lessons/${lessonID}/blocks`, {
          type: item.type,
          payload: item.payload,
          answer: item.answer ?? null,
          maxAttempts: 1,
          afterBlockId: after,
          splitWithPrev: false,
        });
        after = created.id;
      }
      setBlocks(await api.get<Block[]>(`/api/lessons/${lessonID}/blocks`));
      setAiOpen(false);
      setAiItems([]);
    } catch (e) {
      setAiError(e instanceof Error ? e.message : "не удалось добавить упражнения");
    } finally {
      setAiBusy(false);
    }
  }

  async function rename(title: string) {
    const upd = await api.patch<Lesson>(`/api/courses/lessons/${lessonID}`, {
      title,
      published: lesson.published,
      timeLimitSec: lesson.timeLimitSec ?? 0,
    });
    setLesson({ ...lesson, ...upd });
  }

  // лимит времени на прохождение (симуляция ЕГЭ/TOEFL): минуты, 0 = без таймера
  async function saveLimit(minutes: number) {
    const upd = await api.patch<Lesson>(`/api/courses/lessons/${lessonID}`, {
      title: lesson.title,
      published: lesson.published,
      timeLimitSec: Math.max(0, Math.min(240, Math.round(minutes))) * 60,
    });
    setLesson({ ...lesson, ...upd });
  }

  async function openPin() {
    setPinMsg("");
    try {
      setPinClasses(await api.get<Class[]>("/api/classes"));
      setPinOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить классы");
    }
  }

  async function pinToClass(classID: number) {
    try {
      await api.post(`/api/classes/${classID}/pin`, { lessonId: lessonID });
      setPinMsg("Урок закреплён");
      // сразу входим в комнату этого класса — урок уже закреплён
      setTimeout(() => {
        setPinOpen(false);
        nav(`/t/classes/${classID}/room`);
      }, 500);
    } catch (e) {
      setPinMsg(e instanceof Error ? e.message : "Не удалось закрепить");
    }
  }

  // куда вести «Добавить упражнение»: после последнего блока секции (или её заголовка)
  const afterID = workbook
    ? -1
    : cur.blocks.at(-1)?.id ?? cur.marker?.id ?? 0;
  const shown = workbook ? wbBlocks : cur.blocks;

  async function unsplitGroup(questions: Block[]) {
    await Promise.all(questions.map((b) => api.post(`/api/blocks/${b.id}/split`, { splitWithPrev: false })));
    setBlocks(await api.get<Block[]>(`/api/lessons/${lessonID}/blocks`));
  }

  function renderTeacherCard(b: Block, i: number, onUnsplit?: () => void) {
    return (
      <BlockCard
        block={b}
        lessonID={lessonID}
        label={labels.get(b.id) ?? null}
        canUp={i > 0}
        canDown={i < shown.length - 1}
        showAnswers={showAnswers}
        selectMode={selectMode !== null}
        selected={selected.has(b.id)}
        onToggleSelect={() => toggleSelect(b.id)}
        onStartCopyMove={(mode) => startSelect(mode, b.id)}
        onUnsplit={onUnsplit}
        autoEdit={newBlockId === b.id || editingBlockId === b.id}
        onEditorOpen={() => markEditorOpen(b.id)}
        onEditorClose={markEditorClosed}
        onSaved={(saved) => { setBlocks((prev) => prev?.map((x) => (x.id === saved.id ? saved : x)) ?? null); if (newBlockId === saved.id) setNewBlockId(null); }}
        onDeleted={(blockID) => setBlocks((prev) => prev?.filter((x) => x.id !== blockID) ?? null)}
        onCopy={copyBlock}
        onMove={(dir) => moveBlock(b.id, dir)}
      />
    );
  }

 // Нумерация «1.N»:
  // номер получает ЛЮБОЙ блок с заголовком — включая медиа-упражнения
  // («4.», «Complete the sentences», «Correct the mistakes»), а блок без
  // заголовка номер не расходует. Служебные блоки (note, article, divider)
  // упражнением не считаются; группа link с общим заголовком — один номер.
  const labels = numberBlocks(shown, { sections: false });

  async function copyBlock(b: Block) {
    await api.post(`/api/lessons/${lessonID}/blocks`, {
      type: b.type,
      payload: b.payload,
      answer: b.answer ?? null,
      maxAttempts: b.maxAttempts ?? 3,
      workbook: !!b.workbook,
      afterBlockId: b.id,
    });
    setBlocks(await api.get<Block[]>(`/api/lessons/${lessonID}/blocks`));
  }

  function moveBlock(id: number, dir: -1 | 1) {
    const pos = shown.findIndex((b) => b.id === id);
    const to = pos + dir;
    if (pos < 0 || to < 0 || to >= shown.length) return;
    const next = [...shown];
    [next[pos], next[to]] = [next[to], next[pos]];
    order(next.map((b) => String(b.id)));
  }

  return (
    <div className={`space-y-6 ${previewNotice ? "[--bank-top:104px]" : "[--bank-top:64px]"}`}>
   {/* Шапка режима урока: фиксированная, с полосой предпросмотра */}
      <div className="fixed inset-x-0 top-0 z-40">
        <div className="border-b border-hairline bg-white px-4 sm:px-6">
          <div className="flex h-16 items-center">
            <Link to="/t" title="Кабинет" className="flex w-[264px] shrink-0 items-center">
              <img src="/images/vvlab-mark.png" alt="VVLab" className="h-[26px] w-auto" />
            </Link>
            <Link
              to={`/t/courses/${lesson.courseId}`}
              className="hidden items-center gap-1.5 rounded-[10px] bg-page px-4 py-1.5 text-sm font-semibold text-ink-soft hover:text-ink sm:inline-flex"
            >
              ← Назад
            </Link>
            {/* иконка урока: открывает карточку «Текущий урок» */}
            <div className="relative ml-2" ref={infoRef}>
              <button
                onClick={() => setInfoOpen((v) => !v)}
                title="О уроке"
                className={`grid h-8 w-8 place-items-center rounded-[8px] text-sm font-black transition ${
                  infoOpen ? "bg-[#ff7a59] text-white" : "bg-[#ffe3dc] text-[#c2410c] hover:bg-[#ffd2c6]"
                }`}
              >
                {(lesson.title.trim()[0] || "У").toUpperCase()}
              </button>
              {infoOpen && (
                <div className="absolute left-0 top-11 z-50 w-[320px] overflow-hidden rounded-[16px] border border-hairline bg-white p-4 shadow-2xl">
                  <p className="text-[19px] font-black">Текущий урок</p>
                  <div className="mt-4 flex items-center gap-3">
                    {courseInfo?.coverUrl ? (
                      <img src={courseInfo.coverUrl} alt="" className="h-14 w-10 rounded-[6px] object-cover ring-1 ring-black/5" />
                    ) : (
                      <span className="grid h-14 w-10 place-items-center rounded-[6px] bg-brand-soft text-sm font-black text-brand-strong">
                        {(courseInfo?.title || lesson.title).trim()[0]?.toUpperCase()}
                      </span>
                    )}
                    <span className="min-w-0 truncate text-[15px] font-semibold">{courseInfo?.title || "Материал"}</span>
                  </div>
                  {courseInfo?.moduleTitle && (
                    <p className="mt-4 text-[15px] text-ink-soft">Раздел {courseInfo.moduleTitle}</p>
                  )}
                  <div className="mt-3 flex items-center gap-3">
                    <span className="grid h-8 w-8 place-items-center rounded-[8px] bg-[#ffe3dc] text-sm font-black text-[#c2410c]">
                      {(lesson.title.trim()[0] || "У").toUpperCase()}
                    </span>
                    <span className="min-w-0 truncate text-[15px] font-semibold">{lesson.title}</span>
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => setSettingsOpen(true)}
              title="Настройки урока"
              className="ml-1 rounded-[10px] p-2 text-ink-soft hover:bg-page"
            >
              <SettingsIcon size={17} />
            </button>
            <button
              onClick={openPin}
              className="ml-4 inline-flex items-center gap-1.5 rounded-[9px] bg-[#22b7e8] px-3.5 py-2 text-sm font-bold text-white hover:bg-[#199cc7]"
            >
              <Rocket size={16} /> Начать урок
            </button>
          </div>
        </div>
        {previewNotice && (
          <div className="relative flex h-10 items-center justify-center bg-[#22b7e8] px-12 text-sm font-semibold text-white">
            Это режим предпросмотра и редактирования интерактивного урока
            <button
              onClick={() => setPreviewNotice(false)}
              className="absolute right-4 rounded p-1 hover:bg-white/20"
              title="Скрыть"
            >
              ✕
            </button>
          </div>
        )}
      </div>
      {/* отступ под фиксированную шапку/полосу */}
      <div className={previewNotice ? "h-[104px]" : "h-[64px]"} aria-hidden />

      {settingsOpen && (
        <LessonSettingsModal
          lesson={lesson}
          onClose={() => setSettingsOpen(false)}
          onSaved={(updated) => {
            setLesson(updated);
            setSettingsOpen(false);
          }}
          onDeleted={() => nav(`/t/courses/${lesson.courseId}`)}
        />
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            <InlineEdit value={lesson.title} onSave={rename} />
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            className="flex items-center gap-1.5 rounded-card border border-hairline bg-white px-3 py-2 text-sm font-medium text-ink-soft"
            title="лимит времени на прохождение урока"
          >
            <Timer size={15} />
            <input
              type="number"
              min={0}
              max={240}
              defaultValue={(lesson.timeLimitSec ?? 0) / 60 || ""}
              placeholder="0"
              onBlur={(e) => saveLimit(Number(e.target.value || 0))}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              className="w-14 rounded-[6px] border border-hairline px-1.5 py-0.5 text-right font-bold text-ink focus:border-brand focus:outline-none"
            />
            мин
          </label>
          <button
            onClick={openPin}
            className="inline-flex items-center gap-1.5 rounded-card border border-hairline bg-white px-3 py-2 text-sm font-medium text-ink-soft hover:border-brand"
          >
            <Pin size={15} /> В класс
          </button>
        </div>
      </div>

   {/* комната урока: полотно 720px + статичная панель разделов 288px */}
      <div className={`mx-auto w-full ${layoutMode === "student" ? "max-w-[1440px]" : "max-w-[1026px]"}`}>
        <div className={`grid items-start gap-[18px] ${layoutMode === "student" ? "xl:grid-cols-[minmax(0,1fr)_288px]" : "xl:grid-cols-[minmax(0,720px)_288px]"}`}>
          <div className="flex min-h-[calc(100vh-150px)] flex-col rounded-[18px] border border-hairline bg-white px-6 py-[22px]">
          {/* заголовок секции / тетради */}
          <div className="pb-4">
            {workbook ? (
              <h1 className="text-2xl font-black">Упражнения для ДЗ</h1>
            ) : renaming?.at === "head" && renaming.section === idx ? (
              <RenameInput initial={cur.title} onDone={(t) => renameSection(idx, t)} big />
            ) : (
              <button
                onClick={() => setRenaming({ at: "head", section: idx })}
                aria-label="Переименовать секцию"
                className="group/t -ml-2 inline-flex items-center gap-2 rounded-[10px] px-2 py-0.5 text-left text-2xl font-black leading-10 hover:bg-brand-soft/50"
              >
                {cur.title}
                <Pencil size={15} className="text-ink-soft opacity-0 transition group-hover/t:opacity-70" />
              </button>
            )}
          </div>

          {shown.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-[14px] border border-hairline/70 px-6 py-20 text-center">
              <div className="text-5xl leading-none">📖</div>
              <p className="mt-4 text-[15px] leading-6 text-ink-soft">
                В этом разделе еще нет упражнений.
                <br />
                Добавьте упражнение.
              </p>
              <button
                onClick={() => openAddAfter(afterID)}
                className="mt-4 rounded-[9px] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
              >
                Добавить упражнение
              </button>
            </div>
          ) : (
            <>
              {layoutMode === "student" ? (
                <div className="space-y-6">
                  {(() => {
                    const groups = teacherBlockGroups(shown);
                    return groups.map((group, gi) => {
                      const firstBlock = "single" in group ? group.single : (group.prompts[0] ?? group.questions[0]);
                      const firstIndex = firstBlock ? shown.findIndex((b) => b.id === firstBlock.id) : -1;
                      const after = firstIndex > 0 ? shown[firstIndex - 1].id : 0;
                      const inner = "single" in group ? (
                        <div>{renderTeacherCard(group.single, shown.indexOf(group.single))}</div>
                      ) : (
                        <section className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                          <div className="sticky top-28 space-y-2">
                            {group.prompts.map((b) => <div key={b.id}>{renderTeacherCard(b, shown.indexOf(b))}</div>)}
                          </div>
                          <div className="space-y-3 pr-1">
                            {group.questions.map((b) => <div key={b.id}>{renderTeacherCard(b, shown.indexOf(b), () => unsplitGroup(group.questions))}</div>)}
                          </div>
                        </section>
                      );
                      return (
                        <div key={`t-group-${gi}`}>
                          {gi > 0 && (
                            <div className="relative flex h-8 items-center justify-center">
                              <button
                                onClick={() => openAddAfter(after)}
                                title="Добавить упражнение сюда"
                                className="grid h-7 w-7 place-items-center rounded-full border border-hairline bg-white text-ink-soft shadow-sm hover:border-brand hover:text-ink"
                              >
                                +
                              </button>
                            </div>
                          )}
                          {inner}
                        </div>
                      );
                    });
                  })()}
                </div>
              ) : (
              <SortableList
                rows={shown.map((b, i) => ({
                  id: String(b.id),
                  content: (
                    <div className="group/add">
                      <div className="relative flex h-6 items-center justify-center">
                        <button
                          onClick={() => setAddAfter(i === 0 ? 0 : shown[i - 1].id)}
                          title="Добавить упражнение сюда"
                          className="grid h-6 w-6 place-items-center rounded-full border border-hairline bg-white text-ink-soft opacity-0 shadow-sm transition group-hover/add:opacity-100 hover:text-ink"
                        >
                          +
                        </button>
                      </div>
                      {renderTeacherCard(b, i)}
                    </div>
                  ),
                }))}
                onOrder={order}
              />
              )}

              <button
                onClick={() => openAddAfter(afterID)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-[14px] border-[1.6px] border-dashed border-hairline py-[18px] text-sm font-extrabold text-ink-soft hover:border-brand hover:text-ink"
              >
                <Plus size={18} /> Добавить упражнение
              </button>
              <button
                onClick={() => { setAiError(""); setAiOpen(true); }}
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-[14px] border border-brand/30 bg-brand-soft/40 py-3 text-sm font-extrabold text-brand-strong hover:bg-brand-soft"
              >
                <Sparkles size={17} /> Сгенерировать упражнения
              </button>
              <>{aiOpen && createPortal(
  <div className="fixed inset-0 z-[2000] flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8" onMouseDown={() => setAiOpen(false)}>
    <div className="my-2 w-full max-w-[860px] rounded-[18px] bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
      <div className="flex items-start justify-between gap-3 border-b border-hairline px-6 py-4">
        <div>
          <h3 className="flex items-center gap-2 text-xl font-black"><Sparkles size={19} className="text-brand-strong" /> Сгенерировать упражнения</h3>
          <p className="mt-0.5 text-xs text-ink-soft">Пакет по теме с предпросмотром. Без картинок и аудио.</p>
        </div>
        <button onClick={() => setAiOpen(false)} className="rounded-full p-1.5 text-ink-soft hover:bg-page"><X size={20} /></button>
      </div>
      <div className="space-y-4 px-6 py-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_110px_100px]">
          <input value={aiTopic} onChange={(e) => setAiTopic(e.target.value)} placeholder="Тема: Past Perfect, лексика Travel, C2 academic…" className="rounded-lg border border-hairline px-3 py-2 text-sm" />
          <select value={aiLevel} onChange={(e) => setAiLevel(e.target.value)} className="rounded-lg border border-hairline px-2 py-2 text-sm">
            {["A1", "A2", "B1", "B2", "C1", "C2"].map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <input type="number" min={1} max={10} value={aiCount} onChange={(e) => setAiCount(Math.max(1, Math.min(10, Number(e.target.value))))} className="rounded-lg border border-hairline px-3 py-2 text-sm" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(AI_TYPE_LABELS).filter(([t]) => t !== "voice").map(([t, label]) => (
            <button key={t} type="button" onClick={() => toggleAiType(t)} className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${aiTypes.includes(t) ? "border-brand bg-brand-soft text-brand-strong" : "border-hairline text-ink-soft"}`}>{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button disabled={aiBusy} onClick={() => void generateAiPackage()} className="rounded-lg bg-ink px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{aiBusy ? "Генерирую…" : "Сгенерировать"}</button>
          {aiError && <span className="text-xs font-semibold text-red-500">{aiError}</span>}
        </div>
        {aiItems.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Предпросмотр — {aiItems.length} упражнений</p>
            {aiItems.map((item, i) => {
              const p = (item.payload ?? {}) as Record<string, unknown>;
              const heading = String(p.heading || p.question || p.prompt || AI_TYPE_LABELS[item.type] || "Упражнение");
              return (
                <label key={i} className="flex cursor-pointer items-start gap-3 rounded-xl border border-hairline p-3 hover:bg-page/60">
                  <input type="checkbox" checked={aiSelected.has(i)} onChange={() => setAiSelected((prev) => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; })} className="mt-1 h-4 w-4 accent-[#22b7e8]" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><span className="font-semibold">{heading}</span><span className="rounded bg-page px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink-soft">{AI_TYPE_LABELS[item.type] || item.type}</span></span>
                    <span className="mt-1 block truncate text-xs text-ink-soft">
                      {Array.isArray(p.items) ? (p.items as unknown[]).length + " пунктов" : Array.isArray(p.questions) ? (p.questions as unknown[]).length + " вопросов" : Array.isArray(p.gaps) ? (p.gaps as unknown[]).length + " пропусков" : Array.isArray(p.left) ? (p.left as unknown[]).length + " пар" : Array.isArray(p.words) ? "банк слов" : "задание"}
                    </span>
                  </span>
                  <button type="button" disabled={aiBusy} onClick={(e) => { e.preventDefault(); void regenerateAiItem(i); }} className="shrink-0 rounded-lg border border-hairline px-2 py-1 text-xs font-semibold text-ink-soft hover:border-brand hover:text-ink disabled:opacity-40" title="Перегенерировать это упражнение">↻</button>
                </label>
              );
            })}
            <button disabled={aiBusy} onClick={() => void addAiPackage()} className="w-full rounded-lg bg-[#22b7e8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Добавить выбранные в урок</button>
          </div>
        )}
      </div>
    </div>
  </div>,
  document.body,
)}</>
            </>
          )}

     {/* пагинатор — внизу карточки; в пустом разделе его нет */}
          {shown.length > 0 && (
          <div className="mt-4 flex items-center justify-between pt-4">
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => !workbook && goSection(Math.max(0, idx - 1))}
                disabled={workbook || idx === 0}
                aria-label="Предыдущая секция"
                className="grid h-[38px] w-[38px] place-items-center rounded-[10px] border border-hairline bg-white text-ink disabled:opacity-40"
              >
                <ChevronLeft size={18} />
              </button>
              <span className="text-[13px] font-extrabold tabular-nums text-ink-soft">
                {workbook ? 1 : idx + 1} из {workbook ? 1 : sections.length}
              </span>
              <button
                onClick={() => !workbook && goSection(Math.min(sections.length - 1, idx + 1))}
                disabled={workbook || idx === sections.length - 1}
                className="flex h-[38px] items-center gap-1.5 rounded-[10px] bg-brand px-3 text-[13px] font-extrabold text-[#052c34] hover:bg-brand-strong disabled:opacity-40"
              >
                Далее <ChevronRight size={18} />
              </button>
            </div>
          </div>
          )}
        </div>

        <aside
          className="self-start xl:sticky"
          style={{ top: previewNotice ? 112 : 72 }}
        >
          <div className="rounded-[16px] border border-hairline bg-white p-4">
            <h2 className="mb-2 font-bold">Секции</h2>
            <SectionRail
              sections={sections}
              activeIdx={workbook ? -1 : idx}
              workbookActive={workbook}
              renaming={renaming}
              setRenaming={setRenaming}
              onOpen={openSection}
              onRename={renameSection}
              onDelete={deleteSection}
              onOrder={sectionsOrder}
              onAddSection={addSection}
              onOpenWorkbook={() => nav(`/t/lessons/${lessonID}?workbook=1`)}
            />
          </div>
        </aside>
        </div>
      </div>

      {selectMode && (
        <div className="fixed bottom-6 left-1/2 z-[250] flex -translate-x-1/2 items-center gap-2 rounded-[16px] bg-[#3d4250] p-2 shadow-2xl">
          <button
            onClick={() => {
              setSelectMode(null);
              setSelected(new Set());
            }}
            className="rounded-[12px] bg-[#6b7280] px-6 py-3 text-[15px] font-bold text-white hover:bg-[#5b6270]"
          >
            Отмена
          </button>
          <button
            onClick={() => setCmOpen(true)}
            className="inline-flex items-center gap-2 rounded-[12px] bg-[#22b7e8] px-6 py-3 text-[15px] font-bold text-white hover:bg-[#199cc7]"
          >
            {selectMode === "move" ? "Переместить" : "Копировать"}
            <span className="grid h-[22px] min-w-[22px] place-items-center rounded-full bg-white/25 px-1 text-[13px]">
              {selected.size}
            </span>
          </button>
        </div>
      )}

      {cmOpen && selectMode && (
        <CopyMoveDialog
          mode={selectMode}
          count={selected.size}
          onClose={() => setCmOpen(false)}
          onPick={doCopyMove}
        />
      )}

      {pendingAdd !== null && (() => {
        const anchor = shown.find((b) => b.id === pendingAdd);
        const canSplit = !!anchor && !sectionTitle(anchor) && anchor.type !== "divider" && !inExistingSplit(pendingAdd);
        const choose = (split: boolean) => {
          setAddSplit(split);
          setAddAfter(pendingAdd);
          setPendingAdd(null);
        };
        return (
          <div className="fixed inset-0 z-[450] grid place-items-center bg-black/35 px-4">
            <div className="w-full max-w-[460px] rounded-[20px] bg-white p-6 shadow-2xl">
              <h3 className="text-xl font-black">Куда добавить упражнение?</h3>
              <p className="mt-1 text-sm text-ink-soft">По умолчанию новое упражнение встаёт снизу.</p>
              <div className="mt-5 space-y-2">
                <button
                  onClick={() => choose(false)}
                  className="w-full rounded-xl border border-hairline px-4 py-3 text-left hover:border-brand hover:bg-brand-soft/30"
                >
                  <span className="block font-bold">Снизу</span>
                  <span className="text-sm text-ink-soft">Новое упражнение отдельным блоком под предыдущим.</span>
                </button>
                <button
                  disabled={!canSplit}
                  onClick={() => choose(true)}
                  className="w-full rounded-xl border border-hairline px-4 py-3 text-left hover:border-brand hover:bg-brand-soft/30 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="block font-bold">Сплитом</span>
                  <span className="text-sm text-ink-soft">
                    {canSplit
                      ? "Справа от предыдущего условия — картинка/статья слева, упражнение справа."
                      : "Доступно только сразу после статьи, текста, картинки или гифки."}
                  </span>
                </button>
              </div>
              <button onClick={() => setPendingAdd(null)} className="mt-4 w-full rounded-xl py-2 text-sm font-semibold text-ink-soft hover:bg-page">
                Отмена
              </button>
            </div>
          </div>
        );
      })()}

      {addAfter !== null && (
        <TemplatePickerDialog
          open
          value=""
          onPick={async (item: CatalogItem) => {
            await addTemplateAt(item);
          }}
          onClose={() => setAddAfter(null)}
        />
      )}

      {pendingCreate && (
        <ExerciseEditorDialog
          block={pendingCreate.block}
          onClose={() => {
            const tmp = pendingCreate.block.id;
            setPendingCreate(null);
            markEditorClosed();
            void api.del(`/api/blocks/${tmp}`).catch(() => {});
          }}
          onSaved={(saved) => {
            const after = pendingCreate.after;
            setBlocks((prev) => {
              if (!prev) return prev;
              if (prev.some((b) => b.id === saved.id)) return prev;
              const at = after === 0 ? 0 : prev.findIndex((b) => b.id === after) + 1;
              if (at <= 0) return [...prev, saved];
              return [...prev.slice(0, at), saved, ...prev.slice(at)];
            });
            setPendingCreate(null);
            setNewBlockId(null);
            markEditorClosed();
          }}
        />
      )}

      {doneMode && (
        <div className="fixed inset-0 z-[400] grid place-items-center bg-black/35 px-4">
          <div className="w-full max-w-[520px] overflow-hidden rounded-[22px] bg-white shadow-2xl">
            <div className="h-1.5 w-full bg-gradient-to-r from-[#8bd94f] to-[#4caf50]" />
            <div className="relative px-10 pb-8 pt-7 text-center">
              <button onClick={() => setDoneMode(null)} className="absolute right-5 top-5 text-ink-soft/70 hover:text-ink" title="Закрыть">
                ×
              </button>
              <span className="mx-auto grid h-[92px] w-[92px] place-items-center rounded-full bg-gradient-to-br from-[#8bd94f] to-[#4caf50] text-white shadow-lg">
                <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="#fff" strokeWidth="3">
                  <path d="M4 12l5 5L20 6" />
                </svg>
              </span>
              <h3 className="mt-5 text-[26px] font-black leading-tight">
                {doneMode === "move" ? "Упражнения перенесены" : "Упражнения скопированы"}
              </h3>
              <p className="mx-auto mt-3 max-w-[380px] text-[16px] leading-relaxed text-[#3f4557]">
                {doneMode === "move"
                  ? "Упражнения успешно перенесены и доступны в курсе"
                  : "Упражнения успешно скопированы и доступны в курсе"}
              </p>
              <button
                onClick={() => setDoneMode(null)}
                className="mt-6 w-full rounded-[10px] bg-[#22b7e8] py-3 text-[15px] font-bold text-white hover:bg-[#199cc7]"
              >
                Ок
              </button>
            </div>
          </div>
        </div>
      )}

      {pinOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setPinOpen(false)}>
          <div className="w-full max-w-md rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Закрепить урок в классе</h3>
              <button onClick={() => setPinOpen(false)} className="rounded p-1 hover:bg-page"><X size={18} /></button>
            </div>
            <p className="mt-1 text-sm text-ink-soft">Ученики увидят этот урок в комнате класса.</p>
            <div className="mt-3 max-h-72 space-y-1 overflow-auto">
              {pinClasses.map((c) => (
                <button
                  key={c.id}
                  onClick={() => pinToClass(c.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-card px-3 py-2 text-left hover:bg-brand-soft/30"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="block truncate text-xs text-ink-soft">
                      {c.pinnedLessonTitle || "урок не закреплён"}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-brand-strong">Закрепить</span>
                </button>
              ))}
              {pinClasses.length === 0 && <p className="py-4 text-center text-sm text-ink-soft">Сначала создай класс.</p>}
            </div>
            {pinMsg && <p className="mt-3 text-sm font-medium text-brand-strong">{pinMsg}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

// ключ секции для dnd: id заголовка-блока или «v0» для виртуальной первой
function sectionKey(sc: { marker?: Block | null }): string {
  return sc.marker ? String(sc.marker.id) : "v0";
}

// Панель «Секции»: перетаскиваемый список + «Добавить секцию» + «Упражнения для ДЗ».
function SectionRail({
  sections,
  activeIdx,
  workbookActive,
  renaming,
  setRenaming,
  onOpen,
  onRename,
  onDelete,
  onOrder,
  onAddSection,
  onOpenWorkbook,
}: {
  sections: { title: string; blocks: Block[]; marker?: Block | null }[];
  activeIdx: number;
  workbookActive: boolean;
  renaming: Rename;
  setRenaming: (r: Rename) => void;
  onOpen: (i: number) => void;
  onRename: (i: number, title: string) => void;
  onDelete: (i: number) => void;
  onOrder: (ids: string[]) => void;
  onAddSection: () => void;
  onOpenWorkbook: () => void;
}) {
  const ids = sections.map(sectionKey);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function dragEnd(e: { active: { id: string | number }; over: { id: string | number } | null }) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onOrder(arrayMove(ids, from, to));
  }

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul className="space-y-0.5">
            {sections.map((sc, i) => (
              <SectionRow
                key={sectionKey(sc)}
                idKey={sectionKey(sc)}
                title={sc.title}
                index={i}
                active={i === activeIdx}
                draggable={!!sc.marker}
                renaming={renaming?.at === "side" && renaming.section === i}
                onRenameStart={() => setRenaming({ at: "side", section: i })}
                onRename={(t) => onRename(i, t)}
                onDelete={() => onDelete(i)}
                onOpen={() => onOpen(i)}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>

      <button
        onClick={onAddSection}
        className="mt-0.5 flex h-[39px] w-full items-center gap-[9px] rounded-[10px] px-2.5 text-left text-sm font-extrabold hover:bg-brand-soft/60"
      >
        <Plus size={16} className="shrink-0" />
        Добавить секцию
      </button>
      <SurfaceRow active={workbookActive} onOpen={onOpenWorkbook} />
    </>
  );
}

function SectionRow({
  idKey,
  title,
  index,
  active,
  draggable,
  renaming,
  onRenameStart,
  onRename,
  onDelete,
  onOpen,
}: {
  idKey: string;
  title: string;
  index: number;
  active: boolean;
  draggable: boolean;
  renaming: boolean;
  onRenameStart: () => void;
  onRename: (t: string) => void;
  onDelete: () => void;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: idKey });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group relative flex h-[39px] items-center rounded-[10px] ${isDragging ? "z-10 shadow-md" : ""}`}
    >
      {draggable ? (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="Перетащите, чтобы изменить порядок секций"
          title="Перетащите, чтобы изменить порядок секций"
          className="absolute left-[3px] grid h-[26px] w-[22px] cursor-grab touch-none place-items-center rounded-[8px] text-ink-soft opacity-0 group-hover:opacity-100 active:cursor-grabbing"
        >
          <GripVertical size={15} />
        </button>
      ) : null}
      {renaming ? (
        <RenameInput initial={title} onDone={onRename} />
      ) : (
        <button
          onClick={onOpen}
          className={`flex h-[39px] w-full items-center gap-[9px] rounded-[10px] py-[9px] pl-2.5 pr-[62px] text-left text-sm font-extrabold ${
            active ? "bg-brand-soft" : "hover:bg-brand-soft/60"
          }`}
        >
          <i className="h-2 w-2 shrink-0 rounded-full bg-brand" />
          <span className="min-w-0 flex-1 truncate">{title}</span>
        </button>
      )}
      <span className="absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5 opacity-0 group-hover:opacity-100">
        <button
          type="button"
          onClick={onRenameStart}
          aria-label="Переименовать секцию"
          title="Переименовать секцию"
          className="grid h-[26px] w-[26px] place-items-center rounded-[8px] text-ink-soft hover:bg-page hover:text-ink"
        >
          <Pencil size={14} />
        </button>
        {draggable ? (
          <button
            type="button"
            onClick={onDelete}
            aria-label="Удалить секцию"
            title="Удалить секцию"
            className="grid h-[26px] w-[26px] place-items-center rounded-[8px] text-ink-soft hover:bg-page hover:text-danger"
          >
            <Trash2 size={14} />
          </button>
        ) : null}
      </span>
    </li>
  );
}

// «Упражнения для ДЗ» — nav-кнопка в панель (домик) + «?» с их подсказкой на ховере
function SurfaceRow({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  return (
    <ul className="mt-0.5">
      <li className="relative flex h-[39px] items-center gap-2">
        <button
          onClick={onOpen}
          className={`flex h-[39px] min-w-0 flex-1 items-center gap-[9px] rounded-[10px] py-[9px] pl-2.5 pr-2 text-left text-sm font-extrabold ${
            active ? "bg-brand-soft" : "hover:bg-brand-soft/60"
          }`}
        >
          <House size={16} className="shrink-0 text-ink-soft" />
          <span className="min-w-0 flex-1 truncate">Упражнения для ДЗ</span>
        </button>
        <span className="group/h relative flex shrink-0">
          <span
            role="note"
            aria-label={HW_HINT}
            className="grid h-[18px] w-[18px] place-items-center rounded-full border border-hairline text-[11px] font-extrabold leading-none text-ink-soft"
          >
            ?
          </span>
          <span className="pointer-events-none absolute bottom-full right-0 mb-2 w-[240px] rounded-[10px] bg-[#363b4d] px-3 py-2 text-left text-[13px] font-normal leading-snug text-white opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.22)] transition group-hover/h:opacity-100">
            {HW_HINT}
          </span>
        </span>
      </li>
    </ul>
  );
}

// инпут переименования секции (в панели и в заголовке центра)
function RenameInput({ initial, onDone, big }: { initial: string; onDone: (t: string) => void; big?: boolean }) {
  const [val, setVal] = useState(initial);
  return (
    <input
      autoFocus
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onBlur={() => onDone(val)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") onDone(initial);
      }}
      className={
        big
          ? "w-full max-w-md rounded-[10px] border border-brand bg-white px-2 py-0.5 text-2xl font-black leading-10 focus:outline-none"
          : "h-[39px] w-full rounded-[10px] border border-brand bg-white px-2.5 text-sm font-extrabold focus:outline-none"
      }
    />
  );
}

// разбиение блоков урока на секции (границы — текстовые блоки-маркеры
// «— Название —»); marker — сам блок-заголовок
function splitSections(blocks: Block[]): { title: string; blocks: Block[]; marker?: Block | null }[] {
  const out: { title: string; blocks: Block[]; marker?: Block | null }[] = [];
  let cur: { title: string; blocks: Block[]; marker?: Block | null } = { title: "Секция 1", blocks: [] };
  let started = false;
  for (const b of blocks) {
    const m = markerTitle(b);
    if (m) {
      if (started || cur.blocks.length) out.push(cur);
      cur = { title: m, blocks: [], marker: b };
      started = true;
      continue;
    }
    cur.blocks.push(b);
  }
  out.push(cur);
  return out.length ? out : [{ title: "Секция 1", blocks: [] }];
}

function markerTitle(b: Block): string | null {
  return sectionTitle(b);
}
