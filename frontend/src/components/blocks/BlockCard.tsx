// Карточка упражнения в комнате урока: просмотр «как у ученика» + меню «…».
// Правка — отдельным полноэкранным режимом («Редактировать упражнение»).
import { useOutsideClick } from "../../lib/useOutsideClick";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Copy, MoreHorizontal, MoveRight, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import { api } from "../../api";
import type { Block, BlockType, Submission } from "../../types";
import BlockBody, { type Draft } from "./editors";
import ExerciseEditorDialog from "./ExerciseEditorDialog";
import { CATALOG, type CatalogItem } from "./catalog";
import { TemplatePickerDialog } from "./TemplatePicker";
import { TEMPLATE_DESCRIPTIONS, templatePreview } from "./templatePreviews";
import { defaultBlock } from "./payloads";
import { FieldResultsContext, TaskBody, TeacherHintContext } from "../student/TaskViews";
import ConfirmReset from "../teacher/ConfirmReset";

const menuItem = "flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-page";

export default function BlockCard({
  block,
  lessonID,
  label,
  canUp,
  canDown,
  showAnswers,
  onSaved,
  onDeleted,
  onCopy,
  onMove,
  selectMode = false,
  selected = false,
  onToggleSelect,
  onStartCopyMove,
  onUnsplit,
  autoEdit = false,
  onEditorOpen,
  onEditorClose,
}: {
  block: Block;
  lessonID: number;
  label?: string | null;
  canUp?: boolean;
  canDown?: boolean;
  showAnswers?: boolean;
  onSaved: (b: Block) => void;
  onDeleted: (id: number) => void;
  onCopy: (b: Block) => void;
  onMove: (dir: -1 | 1) => void;
  // режим массового выбора для «копировать/переместить в другой урок»
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onStartCopyMove?: (mode: "copy" | "move") => void;
  onUnsplit?: () => void;
  autoEdit?: boolean;
  onEditorOpen?: () => void;
  onEditorClose?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [newEditor, setNewEditor] = useState(false);
  const autoOpened = useRef(false);
  // после сохранения упражнения пересобираем превью: иначе внутреннее
  // состояние теста помнит старый набор вопросов и падает с пустым экраном
  const previewSig = JSON.stringify({ p: block.payload, a: block.answer ?? null });
  useEffect(() => {
    setPreviewKey((k) => k + 1);
    setPreviewSubs([]);
    setArticleDraft({ payload: block.payload, answer: block.answer ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.id, previewSig]);
  useEffect(() => {
    if (autoEdit && !autoOpened.current) {
      autoOpened.current = true;
      setNewEditor(true);
      onEditorOpen?.();
    }
  }, [autoEdit]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // локальные «ответы» предпросмотра: ведут себя как ответы ученика, но не сохраняются
  const [previewSubs, setPreviewSubs] = useState<Submission[]>([]);
  const [previewKey, setPreviewKey] = useState(0);
  const [articleDraft, setArticleDraft] = useState<Draft>({ payload: block.payload, answer: block.answer ?? null });
  const [articleDirty, setArticleDirty] = useState(false);
  const [articleSaving, setArticleSaving] = useState(false);
  const [articleSaved, setArticleSaved] = useState(false);
  const isTextBlock = block.type === "article" || block.type === "text" || block.type === "note" || block.type === "private_note";

  // проверка ответа тем же кодом, что у ученика; попытки не расходуются и не пишутся в базу
  async function previewSubmit(answer: unknown, focus?: number) {
    const res = await api.post<{ status: string; ok?: boolean; fields?: boolean[]; correct?: unknown }>(
      `/api/blocks/${block.id}/preview-check`,
      { answer },
    );
    setPreviewSubs((prev) => [
      ...prev,
      {
        id: -(prev.length + 1),
        studentId: 0,
        lessonId: lessonID,
        blockId: block.id,
        attempt: prev.length + 1,
        status: res.status,
        answer,
        fieldResults: res.fields ?? null,
        focusField: focus ?? null,
        isTeacher: false,
      } as Submission,
    ]);
    return res;
  }
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const original: Draft = { payload: block.payload, answer: block.answer ?? null };
  const [draft, setDraft] = useState<Draft>(original);
  const [type, setType] = useState<BlockType>(block.type);
  const [attempts, setAttempts] = useState(3);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [lessons, setLessons] = useState<{ id: number; title: string; module?: string }[]>([]);
  const [target, setTarget] = useState(0);
  const [moveMode, setMoveMode] = useState<"move" | "copy">("move");
  const menuRef = useRef<HTMLDivElement>(null);

  // текущий пункт каталога для селектора шаблона (у cloze/embed есть варианты)
  function catalogValue(t: BlockType, d: Draft): string {
    const p = d.payload as { mode?: string; provider?: string } | null;
    if (t === "cloze") return p?.mode === "select" ? "cloze_select" : "cloze_enter";
    if (t === "embed") return CATALOG.find((c) => c.blockType === "embed" && c.variant === p?.provider)?.id ?? "wordwall";
    return CATALOG.find((c) => c.blockType === t)?.id ?? t;
  }

  useEffect(() => {
    if (!isTextBlock) return;
    // не затираем то, что учитель печатает прямо сейчас
    if (articleDirty) return;
    setArticleDraft({ payload: block.payload, answer: block.answer ?? null });
  }, [block.id, block.payload, block.type, isTextBlock, articleDirty]);

  useEffect(() => {
    if (!articleDirty || !isTextBlock) return;
    const timer = setTimeout(async () => {
      setArticleSaving(true);
      try {
        const saved = await api.patch<Block>(`/api/blocks/${block.id}`, {
          type: block.type,
          payload: articleDraft.payload,
          answer: articleDraft.answer,
          maxAttempts: block.maxAttempts ?? 3,
        });
        onSaved(saved);
        setArticleDirty(false);
        setArticleSaved(true);
      } catch {
        // оставляем «Не сохранено» — учитель увидит статус
      } finally {
        setArticleSaving(false);
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [articleDraft, articleDirty, block.id, block.maxAttempts, block.type, isTextBlock, onSaved]);

  function startEditing() {
    setMenu(false);
    setPickerOpen(false);
    setDraft({ payload: block.payload, answer: block.answer ?? null });
    setType(block.type);
    setAttempts(3);
    setError("");
    setEditing(true);
  }

  function changeTemplate(id: string) {
    const item = CATALOG.find((c) => c.id === id);
    if (!item || id === catalogValue(type, draft)) return;
    if (!window.confirm(`Содержимое блока будет заменено шаблоном «${item.title}». Продолжить?`)) return;
    const next = defaultBlock(item.blockType, item.variant);
    setType(item.blockType);
    setDraft({ payload: next.payload, answer: next.answer });
    setAttempts(3);
    setError("");
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const saved = await api.patch<Block>(`/api/blocks/${block.id}`, { type, ...draft, maxAttempts: attempts });
      onSaved(saved);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  async function openPicker(mode: "move" | "copy") {
    setMoveMode(mode);
    setMoveOpen(true);
    try {
      const lesson = await api.get<{ courseId: number }>(`/api/courses/lessons/${lessonID}`);
      const course = await api.get<{ modules?: { title: string; lessons: { id: number; title: string }[] }[] }>(`/api/courses/${lesson.courseId}`);
      const list: { id: number; title: string; module?: string }[] = [];
      for (const m of course.modules ?? []) for (const l of m.lessons ?? []) {
        list.push({ id: l.id, title: l.title, module: m.title });
      }
      setLessons(list);
      setTarget(list.find((l) => l.id !== lessonID)?.id ?? 0);
    } catch {
      setLessons([]);
    }
  }

  async function remove() {
    await api.del(`/api/blocks/${block.id}`);
    setConfirmDelete(false);
    onDeleted(block.id);
  }

  useOutsideClick(menuRef, () => setMenu(false), menu);
  const currentTemplateID = catalogValue(type, draft);
  const currentTemplate = CATALOG.find((c) => c.id === currentTemplateID);

  return (
    <div className={selectMode ? `relative rounded-[12px] transition ${selected ? "bg-[#e8f6fd] ring-2 ring-[#22b7e8]/50" : ""}` : undefined}>
      {selectMode && (
        <button
          onClick={() => onToggleSelect?.()}
          className="absolute right-3 top-3 z-20 grid h-6 w-6 place-items-center rounded-[5px] border"
          style={{
            background: selected ? "#22b7e8" : "#fff",
            borderColor: selected ? "#22b7e8" : "#cbd2df",
          }}
          title={selected ? "Убрать из выбранных" : "Выбрать упражнение"}
        >
          {selected && (
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#fff" strokeWidth="3">
              <path d="M4 12l5 5L20 6" />
            </svg>
          )}
        </button>
      )}
      <div className="mb-2 flex itemsems-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">
          {label && <span className="rounded bg-brand-soft/70 px-1.5 py-0.5 text-brand-strong">{label}</span>}
        </div>
        <div className="relative shrink-0" ref={menuRef}>
          <button
            onClick={() => setMenu((v) => !v)}
            aria-label="Действия"
            className="rounded-full p-1.5 text-ink-soft hover:bg-page"
          >
            <MoreHorizontal size={18} />
          </button>
          {menu && (
            <div className="absolute right-0 z-30 mt-1 w-64 overflow-hidden rounded-xl border border-hairline bg-white py-1 shadow-lg">
              <button className={menuItem} onClick={() => { setMenu(false); setNewEditor(true); onEditorOpen?.(); }}>
                <Pencil size={15} /> Редактировать упражнение
              </button>
              <button className={menuItem} onClick={() => { setMenu(false); onCopy(block); }}>
                <Copy size={15} /> Дублировать
              </button>
              {onUnsplit && (
                <button className={menuItem} onClick={() => { setMenu(false); onUnsplit(); }}>
                  <ArrowDown size={15} /> Убрать сплит
                </button>
              )}
              <button className={menuItem + (canUp ? "" : " opacity-40")} disabled={!canUp} onClick={() => { setMenu(false); onMove(-1); }}>
                <ArrowUp size={15} /> Переместить выше
              </button>
              <button className={menuItem + (canDown ? "" : " opacity-40")} disabled={!canDown} onClick={() => { setMenu(false); onMove(1); }}>
                <ArrowDown size={15} /> Переместить ниже
              </button>
              <button
                className={menuItem}
                onClick={() => {
                  setMenu(false);
                  onStartCopyMove?.("move");
                }}
              >
                <MoveRight size={15} /> Переместить в…
              </button>
              <button className={menuItem} onClick={() => { setMenu(false); onStartCopyMove?.("copy"); }}>
                <Copy size={15} /> Копировать в…
              </button>
              <button
                className={menuItem}
                onClick={() => {
                  setMenu(false);
                  setResetOpen(true);
                }}
              >
                <RotateCcw size={15} /> Сбросить ответы
              </button>
              <button className={menuItem + " text-danger"} onClick={() => { setMenu(false); setConfirmDelete(true); }}>
                <Trash2 size={15} /> Удалить упражнение
              </button>
            </div>
          )}
        </div>
      </div>

      <TeacherHintContext.Provider value={true}>
        <FieldResultsContext.Provider value={previewSubs}>
          {isTextBlock ? (
            <div className="mt-2">
              <BlockBody
                type={block.type}
                draft={articleDraft}
                setDraft={(d) => { setArticleDraft(d); setArticleDirty(true); setArticleSaved(false); }}
                hideHeading
              />
              <p className="mt-2 text-xs text-ink-soft">
                {articleSaving ? "Сохраняем…" : articleDirty ? "Есть несохранённые изменения…" : articleSaved ? "Сохранено" : "Изменения сохраняются автоматически"}
              </p>
            </div>
          ) : (
          <TaskBody
            key={`preview-${block.id}-${previewKey}`}
            block={block}
            submit={previewSubmit}
            checkAnswer={async (answer, opts) => api.post(`/api/blocks/${block.id}/preview-check`, { answer, ...opts })}
            editorMode
            showAnswers={showAnswers}
            revealCorrect
            teacherSubmissions={previewSubs}
            studentAnswer={previewSubs.at(-1)?.answer}
          />
          )}
        </FieldResultsContext.Provider>
      </TeacherHintContext.Provider>

      {moveOpen && createPortal(
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/30 p-4">
          <div className="w-full max-w-md rounded-card border border-hairline bg-white p-5">
            <h2 className="mb-3 text-lg font-bold">{moveMode === "move" ? "Переместить упражнение" : "Копировать упражнение"}</h2>
            {lessons.length === 0 ? (
              <p className="text-sm text-ink-soft">Не удалось загрузить уроки курса.</p>
            ) : (
              <select
                value={target}
                onChange={(e) => setTarget(Number(e.target.value))}
                className="w-full rounded-lg border border-hairline px-3 py-2 text-sm"
              >
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {(l.module ? l.module + " / " : "") + l.title}
                  </option>
                ))}
              </select>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setMoveOpen(false)} className="rounded-full border border-hairline bg-white px-4 py-2 text-sm font-semibold hover:border-brand">
                Отмена
              </button>
              <button
                disabled={!target}
                onClick={async () => {
                  if (moveMode === "move") {
                    await api.post(`/api/blocks/${block.id}/move`, { lessonId: target });
                    onDeleted(block.id);
                  } else {
                    await api.post(`/api/blocks/${block.id}/copy`, { lessonId: target });
                    window.alert("Скопировано в выбранный урок");
                  }
                  setMoveOpen(false);
                }}
                className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
              >
                {moveMode === "move" ? "Переместить" : "Скопировать"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {newEditor && (
        <ExerciseEditorDialog
          block={block}
          onClose={() => { setNewEditor(false); onEditorClose?.(); }}
          onSaved={(saved) => {
            setNewEditor(false);
            onEditorClose?.();
            onSaved(saved);
          }}
        />
      )}

      {confirmDelete && createPortal(
        <div className="fixed inset-0 z-[300] grid place-items-center bg-black/35 px-4">
          <div className="w-full max-w-[520px] overflow-hidden rounded-[22px] bg-white shadow-2xl">
            <div className="h-1.5 w-full bg-gradient-to-r from-[#ff5f5f] to-[#ffb347]" />
            <div className="relative px-10 pb-8 pt-7 text-center">
              <button onClick={() => setConfirmDelete(false)} className="absolute right-5 top-5 text-ink-soft/70 hover:text-ink" title="Закрыть">
                <X size={22} />
              </button>
              <span className="mx-auto grid h-[92px] w-[92px] place-items-center rounded-full bg-gradient-to-br from-[#ff8a4c] to-[#f2545b] text-white shadow-lg">
                <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M12 3l10 18H2L12 3z" strokeLinejoin="round" />
                  <path d="M12 10v5" strokeLinecap="round" />
                  <circle cx="12" cy="18" r="0.8" fill="currentColor" />
                </svg>
              </span>
              <h3 className="mt-5 text-[26px] font-black leading-tight">Удалить упражнение</h3>
              <p className="mx-auto mt-3 max-w-[380px] text-[16px] leading-relaxed text-[#3f4557]">
                Вы уверены, что хотите удалить упражнение со всеми ответами?
              </p>
              <div className="mt-6 flex justify-center gap-3">
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="min-w-[130px] rounded-[10px] bg-[#f3f5f9] py-3 text-[15px] font-bold text-ink hover:bg-hairline"
                >
                  Нет
                </button>
                <button
                  onClick={remove}
                  className="min-w-[130px] rounded-[10px] bg-[#22b7e8] py-3 text-[15px] font-bold text-white hover:bg-[#199cc7]"
                >
                  Да
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {editing && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-page">
          <div className="mx-auto max-w-3xl px-4 py-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold">Редактировать упражнение</h1>
              </div>
              <button onClick={() => setEditing(false)} className="rounded-full border border-hairline bg-white p-2 hover:border-brand" aria-label="Закрыть">
                <X size={18} />
              </button>
            </div>
            <div className="mb-3 rounded-card border border-hairline bg-white p-3">
              <div className="flex flex-wrap items-center gap-3">
                {currentTemplate && (
                  <img
                    src={templatePreview(currentTemplate.id)}
                    alt=""
                    className="h-20 w-36 shrink-0 rounded-xl border border-hairline object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Шаблон</p>
                  <p className="mt-0.5 text-sm font-bold">{currentTemplate?.title ?? type}</p>
                  <p className="text-xs text-ink-soft">
                    {currentTemplate ? TEMPLATE_DESCRIPTIONS[currentTemplate.id] : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="rounded-full border border-hairline bg-white px-4 py-2 text-sm font-semibold hover:border-brand"
                >
                  Сменить шаблон
                </button>
              </div>
              <p className="mt-2 text-xs text-ink-soft">
                При смене шаблона содержимое будет заменено пустым шаблоном нового типа.
              </p>
            </div>
            {currentTemplate && (
              <TemplatePickerDialog
                open={pickerOpen}
                value={currentTemplate.id}
                onPick={(item: CatalogItem) => changeTemplate(item.id)}
                onClose={() => setPickerOpen(false)}
              />
            )}
            <div className="rounded-card border border-hairline bg-white p-4">
              <BlockBody type={type} draft={draft} setDraft={setDraft} />
            </div>
            <div className="mt-4 flex items-center justify-end">
              <div className="flex gap-2">
                <button onClick={() => { setDraft(original); setType(block.type); setAttempts(3); setEditing(false); }} className="rounded-full border border-hairline bg-white px-4 py-2 text-sm font-semibold hover:border-brand">
                  Отмена
                </button>
                <button onClick={save} disabled={busy} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-strong disabled:opacity-50">
                  {busy ? "Сохраняем…" : "Сохранить"}
                </button>
              </div>
            </div>
            {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
          </div>
        </div>
      )}
            <ConfirmReset
        open={resetOpen}
        busy={resetBusy}
        onCancel={() => setResetOpen(false)}
        onConfirm={async () => {
          setResetBusy(true);
          try {
            await api.post(`/api/blocks/${block.id}/reset-answers`, {});
            setPreviewSubs([]);
            setPreviewKey((k) => k + 1);
            setResetOpen(false);
          } catch {
            window.alert("Не удалось сбросить ответы");
          } finally {
            setResetBusy(false);
          }
        }}
      />
    </div>
  );
}
