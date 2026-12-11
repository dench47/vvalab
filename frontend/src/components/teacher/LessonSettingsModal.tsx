// Окно «Редактировать урок» — вкладки вкладки Основные / Оформление / Теги,
// обложка, название, описание, удаление, переключатели оформления и теги.
import { useEffect, useRef, useState } from "react";
import { api } from "../../api";
import type { LessonWithCourse } from "../../types";

type Tags = {
  age?: string;
  level?: string;
  kind?: string;
  skills?: string;
  time?: string;
  grammar?: string[];
  vocabulary?: string[];
  functions?: string[];
  other?: string[];
};

type Options = { reactions?: boolean; background?: boolean };

const SELECTS: { key: keyof Tags; label: string; placeholder: string; values: string[] }[] = [
  { key: "age", label: "Возраст", placeholder: "Выберите возраст", values: ["Дети", "Подростки", "Взрослые"] },
  { key: "level", label: "Уровень", placeholder: "Выберите уровень", values: ["A1", "A2", "B1", "B2", "C1", "C2"] },
  { key: "kind", label: "Тип", placeholder: "Выберите тип", values: ["Индивидуальный", "Групповой", "Экзаменационный"] },
  { key: "skills", label: "Навыки", placeholder: "Выберите навык", values: ["Reading", "Listening", "Writing", "Speaking", "Grammar", "Vocabulary"] },
  { key: "time", label: "Время", placeholder: "Выберите время", values: ["15 минут", "30 минут", "45 минут", "60 минут", "90 минут"] },
];

const LISTS: { key: "grammar" | "vocabulary" | "functions" | "other"; label: string }[] = [
  { key: "grammar", label: "Грамматика" },
  { key: "vocabulary", label: "Лексика" },
  { key: "functions", label: "Функции" },
  { key: "other", label: "Другое" },
];

export default function LessonSettingsModal({
  lesson,
  onClose,
  onSaved,
  onDeleted,
}: {
  lesson: LessonWithCourse;
  onClose: () => void;
  onSaved: (l: LessonWithCourse) => void;
  onDeleted: () => void;
}) {
  const [tab, setTab] = useState<"main" | "look" | "tags">("main");
  const [title, setTitle] = useState(lesson.title);
  const [description, setDescription] = useState(lesson.description ?? "");
  const [cover, setCover] = useState(lesson.coverUrl ?? "");
  const [tags, setTags] = useState<Tags>((lesson.tags as Tags) ?? {});
  const [options, setOptions] = useState<Options>((lesson.options as Options) ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function uploadCover(file: File) {
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const m = await api.upload<{ url: string }>("/api/media", form);
      setCover(m.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось загрузить обложку");
    }
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      const upd = await api.patch<LessonWithCourse>(`/api/courses/lessons/${lesson.id}`, {
        title: title.trim(),
        published: lesson.published,
        timeLimitSec: lesson.timeLimitSec ?? 0,
        coverUrl: cover,
        description,
        tags,
        options,
      });
      onSaved({ ...lesson, ...upd });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Удалить урок «${lesson.title}»?`)) return;
    try {
      await api.del(`/api/courses/lessons/${lesson.id}`);
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось удалить урок");
    }
  }

  const row = "flex items-start gap-4 border-b border-hairline px-8 py-4";
  const label = "w-[132px] shrink-0 pt-2 text-sm font-semibold text-[#7b7f95]";
  const input = "w-full rounded-[10px] border border-hairline bg-white px-3 py-2.5 text-sm focus:border-[#22b7e8] focus:outline-none";

  function listRow(key: "grammar" | "vocabulary" | "functions" | "other", text: string) {
    const arr = tags[key] ?? [];
    return (
      <div key={key} className={row}>
        <span className={label}>{text}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <input
              placeholder="Введите название"
              className={input}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                const v = (e.target as HTMLInputElement).value.trim();
                if (!v) return;
                setTags({ ...tags, [key]: [...arr, v] });
                (e.target as HTMLInputElement).value = "";
              }}
            />
            <button
              type="button"
              onClick={(e) => {
                const inp = (e.currentTarget.previousElementSibling as HTMLInputElement) ?? null;
                const v = inp?.value.trim();
                if (!v) return;
                setTags({ ...tags, [key]: [...arr, v] });
                if (inp) inp.value = "";
              }}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#57d2f7] text-lg font-bold text-white hover:bg-[#22b7e8]"
            >
              +
            </button>
          </div>
          {arr.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {arr.map((v) => (
                <button
                  key={v}
                  onClick={() => setTags({ ...tags, [key]: arr.filter((x) => x !== v) })}
                  className="rounded-full bg-[#eaf7fd] px-2.5 py-1 text-xs font-semibold text-[#0e7490] hover:bg-[#d3effb]"
                  title="убрать"
                >
                  {v} ✕
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/45 p-6 pt-14" onClick={onClose}>
      <div
        className="w-full max-w-[740px] overflow-hidden rounded-[16px] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-8 pt-6">
          <h2 className="text-[26px] font-black text-[#2b2f45]">Редактировать урок</h2>
          <button onClick={onClose} className="rounded p-1 text-[#9aa0b5] hover:bg-page" title="Закрыть">
            ✕
          </button>
        </div>

        <div className="mt-4 flex gap-6 border-b border-hairline px-8">
          {[
            ["main", "Основные"],
            ["look", "Оформление"],
            ["tags", "Теги"],
          ].map(([key, text]) => (
            <button
              key={key}
              onClick={() => setTab(key as typeof tab)}
              className={`-mb-px border-b-2 pb-2.5 text-[15px] font-semibold transition-colors ${
                tab === key
                  ? "border-[#22b7e8] text-[#2b2f45]"
                  : "border-transparent text-[#9aa0b5] hover:text-[#2b2f45]"
              }`}
            >
              {text}
            </button>
          ))}
        </div>

        <div className="max-h-[62vh] overflow-y-auto">
          {tab === "main" && (
            <>
              <div className={row}>
                <span className={label}>Обложка</span>
                <div className="flex items-start gap-4">
                  {cover ? (
                    <img src={cover} alt="" className="h-[100px] w-[100px] rounded-[10px] object-cover" />
                  ) : (
                    <span className="grid h-[100px] w-[100px] place-items-center rounded-[10px] bg-[#e6f8fe] text-4xl font-black text-[#22b7e8]/50">
                      {(title.trim()[0] ?? "У").toUpperCase()}
                    </span>
                  )}
                  <div>
                    <button
                      onClick={() => fileRef.current?.click()}
                      className="rounded-[10px] bg-[#f3f4fa] px-5 py-2.5 text-sm font-semibold text-[#2b2f45] hover:bg-[#e9ebf5]"
                    >
                      Загрузить
                    </button>
                    <p className="mt-2 text-xs text-[#9aa0b5]">PNG или JPEG</p>
                    <p className="text-xs text-[#9aa0b5]">Ширина до 500 px | Высота до 500 px</p>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadCover(f);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className={row}>
                <label className={label} htmlFor="ls-title">
                  Название
                </label>
                <input id="ls-title" value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
              </div>

              <div className={row}>
                <label className={label} htmlFor="ls-desc">
                  Описание
                </label>
                <textarea
                  id="ls-desc"
                  rows={6}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Введите описание"
                  className={`${input} resize-none`}
                />
              </div>

              <div className={row}>
                <span className={label}>Удалить</span>
                <button
                  onClick={remove}
                  className="rounded-[10px] bg-[#ff5b6e] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#ef4759]"
                >
                  Удалить
                </button>
              </div>
            </>
          )}

          {tab === "look" && (
            <>
              <div className={row}>
                <span className={label}>Реакции на ответы ⓘ</span>
                <button
                  onClick={() => setOptions({ ...options, reactions: !options.reactions })}
                  className={`relative h-6 w-11 rounded-full transition-colors ${options.reactions ? "bg-[#22b7e8]" : "bg-[#dfe3ee]"}`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${options.reactions ? "left-[22px]" : "left-0.5"}`}
                  />
                </button>
              </div>
              <div className={row}>
                <span className={label}>Фон в уроке ⓘ</span>
                <button
                  onClick={() => setOptions({ ...options, background: !options.background })}
                  className={`relative h-6 w-11 rounded-full transition-colors ${options.background ? "bg-[#22b7e8]" : "bg-[#dfe3ee]"}`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${options.background ? "left-[22px]" : "left-0.5"}`}
                  />
                </button>
              </div>
            </>
          )}

          {tab === "tags" && (
            <>
              {SELECTS.map((s) => (
                <div key={s.key} className={row}>
                  <span className={label}>{s.label}</span>
                  <select
                    value={(tags[s.key] as string) ?? ""}
                    onChange={(e) => setTags({ ...tags, [s.key]: e.target.value })}
                    className={`${input} text-${(tags[s.key] as string) ? "ink" : "[#9aa0b5]"}`}
                  >
                    <option value="">{s.placeholder}</option>
                    {s.values.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
              {LISTS.map((l) => listRow(l.key, l.label))}
            </>
          )}
        </div>

        {error && <p className="px-8 pb-2 text-sm text-danger">{error}</p>}

        <div className="flex justify-center gap-4 px-8 py-5">
          <button
            onClick={onClose}
            className="min-w-[140px] rounded-[10px] bg-[#f3f4fa] px-6 py-2.5 text-sm font-semibold text-[#2b2f45] hover:bg-[#e9ebf5]"
          >
            Отмена
          </button>
          <button
            onClick={save}
            disabled={busy}
            className="min-w-[140px] rounded-[10px] bg-[#57d2f7] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#22b7e8] disabled:opacity-60"
          >
            Сохранить
          </button>
        </div>
      </div>
    </div>
  );
}
