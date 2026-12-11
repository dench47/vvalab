// Редакторы блоков по шаблонам.
// Черновик {payload, answer} живёт в BlockCard, сохранение — кнопкой карточки.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import Html from "../Html";
import RichTextEditor from "./RichTextEditor";
import ImageCropModal from "./ImageCropModal";
import type {
  AudioPayload,
  BlockType,
  ClozeAnswer,
  ClozePayload,
  ColumnsAnswer,
  ColumnsPayload,
  DragWordImageAnswer,
  DragWordImagePayload,
  EmbedPayload,
  EnterWordImageAnswer,
  EnterWordImagePayload,
  EssayPayload,
  GalleryPayload,
  GifPayload,
  LinkPayload,
  MatchAnswer,
  MatchPayload,
  MediaUpload,
  OrderAnswer,
  OrderPayload,
  SelectWordImageAnswer,
  SelectWordImagePayload,
  TestAnswer,
  TestPayload,
  TextPayload,
  TrueFalseAnswer,
  TrueFalsePayload,
  UnscrambleAnswer,
  UnscramblePayload,
  VideoPayload,
  VoicePayload,
  WordBankAnswer,
  WordBankPayload,
  WordlistPayload,
} from "../../types";
import { GAP } from "./payloads";

export type Draft = { payload: unknown; answer: unknown };
export type SetDraft = (d: Draft) => void;

// В полноэкранном редакторе заголовок уже есть сверху, поэтому заголовки
// внутри конкретного редактора не дублируем.
export const HideEditorHeadingContext = createContext(false);

const inp =
  "w-full rounded-lg border border-hairline px-3 py-2 text-sm focus:border-brand focus:outline-none";
const small = "rounded-lg border border-hairline bg-white px-3 py-1.5 text-sm hover:border-brand disabled:opacity-50";

// Короткое поле с тем же редактором форматирования, что и у больших текстов:
// учитель может выделить слово цветом прямо в варианте/пункте/заголовке.
function RichInput({ value, onChange, placeholder, wide, onPasteText }: { value: string; onChange: (html: string) => void; placeholder?: string; wide?: boolean; onPasteText?: (text: string) => void }) {
  return (
    <div className={wide ? "w-full" : "min-w-0 flex-1"}>
      <RichTextEditor compact value={value} onChange={onChange} placeholder={placeholder} minHeight={wide ? 46 : 36} onPasteText={onPasteText} />
    </div>
  );
}

export default function BlockBody({ type, draft, setDraft, hideHeading }: { type: BlockType; draft: Draft; setDraft: SetDraft; hideHeading?: boolean }) {
  switch (type) {
    case "article":
      return <ArticleEditor draft={draft} setDraft={setDraft} hideHeading={hideHeading} />;
    case "text":
    case "note":
    case "private_note":
      return <BodyEditor draft={draft} setDraft={setDraft} hideHeading={hideHeading} />;
    case "divider":
      return <p className="text-sm text-ink-soft">Разделитель — ничего заполнять не нужно.</p>;
    case "image_stack":
    case "carousel":
      return <GalleryEditor draft={draft} setDraft={setDraft} />;
    case "gif":
      return <GifEditor draft={draft} setDraft={setDraft} />;
    case "audio":
      return <AudioEditor draft={draft} setDraft={setDraft} />;
    case "video":
      return <VideoEditor draft={draft} setDraft={setDraft} />;
    case "link":
      return <LinkEditor draft={draft} setDraft={setDraft} />;
    case "embed":
      return <EmbedEditor draft={draft} setDraft={setDraft} />;
    case "test":
      return <TestEditor draft={draft} setDraft={setDraft} />;
    case "true_false":
      return <TrueFalseEditor draft={draft} setDraft={setDraft} />;
    case "cloze":
      return <ClozeEditor draft={draft} setDraft={setDraft} />;
    case "word_bank":
      return <WordBankEditor draft={draft} setDraft={setDraft} />;
    case "sentence":
      return <OrderEditor draft={draft} setDraft={setDraft} splitWords />;
    case "text_order":
      return <OrderEditor draft={draft} setDraft={setDraft} />;
    case "match_words":
      return <MatchEditor draft={draft} setDraft={setDraft} />;
    case "columns":
      return <ColumnsEditor draft={draft} setDraft={setDraft} />;
    case "wordlist":
      return <WordlistEditor draft={draft} setDraft={setDraft} />;
    case "unscramble":
      return <UnscrambleEditor draft={draft} setDraft={setDraft} />;
    case "essay":
      return <EssayEditor draft={draft} setDraft={setDraft} />;
    case "voice":
      return <VoiceEditor draft={draft} setDraft={setDraft} />;
    case "drag_word_image":
      return <DragWordImageEditor draft={draft} setDraft={setDraft} />;
    case "enter_word_image":
      return <EnterWordImageEditor draft={draft} setDraft={setDraft} />;
    case "select_word_image":
      return <SelectWordImageEditor draft={draft} setDraft={setDraft} />;
  }
}

/* ── общие поля ── */

function Heading({ draft, setDraft, placeholder }: { draft: Draft; setDraft: SetDraft; placeholder?: string }) {
  const hidden = useContext(HideEditorHeadingContext);
  const p = draft.payload as { heading?: string };
  return (
    hidden ? null : (
    <RichTextEditor
      value={p.heading ?? ""}
      onChange={(heading) => setDraft({ ...draft, payload: { ...p, heading } })}
      placeholder={placeholder ?? "Задание для ученика (заголовок блока)"}
      minHeight={64}
    />
    )
  );
}

function UploadButton({ onUploaded, accept, label }: { onUploaded: (m: MediaUpload) => void; accept: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <input
        ref={ref}
        type="file"
        accept={accept}
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setBusy(true);
          setError("");
          try {
            const form = new FormData();
            form.append("file", file);
            onUploaded(await api.upload<MediaUpload>("/api/media", form));
          } catch (err) {
            setError(err instanceof Error ? err.message : "не удалось загрузить");
          } finally {
            setBusy(false);
            if (ref.current) ref.current.value = "";
          }
        }}
      />
      <button type="button" onClick={() => ref.current?.click()} disabled={busy} className={small}>
        {busy ? "Загружаем…" : label}
      </button>
      {error && <span className="text-sm text-danger">{error}</span>}
    </span>
  );
}

function RemoveBtn({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button type="button" onClick={onClick} title={title} className="shrink-0 px-1 text-ink-soft/70 hover:text-danger">
      ✕
    </button>
  );
}

/* ── человеческий текст вместо HTML ── */

// Абзацы в тексте хранятся как <br>. Учителю показываем обычные переносы строк,
// а при сохранении возвращаем <br>, чтобы старый просмотр не сломался.
const GAP_MARK = "___";

function htmlToEditable(html: string): string {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<\/p>/gi, "\n")
    .replace(/&nbsp;/gi, " ")
    .replace(/\n{3,}/g, "\n\n");
}

function editableToHtml(text: string): string {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\n/g, "<br>");
}

// «Текст с GAP» ↔ «текст с ___»: учитель видит понятные пропуски,
// а не [[went|go|gone]] и не HTML-теги.
function textToEditable(text: string): string {
  return String(text || "")
    .split(GAP)
    .map((s) => htmlToEditable(s).trim())
    .join(` ${GAP_MARK} `);
}

function editableParts(text: string): { segments: string[]; count: number } {
  const parts = String(text || "").split(/(_{3,})/g);
  return { segments: parts.filter((_, i) => i % 2 === 0), count: Math.floor(parts.length / 2) };
}

function editableToText(text: string): string {
  return editableParts(text)
    .segments.map((s) => editableToHtml(s))
    .join(GAP)
    .trim();
}

// Богатый текст с пропусками: в редакторе пропуск — это «___», в данных — GAP.
// Форматирование (цвет/жирный) сохраняется вокруг пропусков.
function gapTextToRich(text: string): string {
  return String(text || "").split(GAP).join("___");
}

function richToGapText(html: string): string {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "<br>")
    .split(/_{3,}/g)
    .join(GAP);
}

/* ── текстовые ── */

export function ArticleEditor({ draft, setDraft, hideHeading }: { draft: Draft; setDraft: SetDraft; hideHeading?: boolean }) {
  const p = draft.payload as TextPayload;
  return (
    <div className="space-y-3">
      {!hideHeading && <Heading draft={draft} setDraft={setDraft} />}
      <RichTextEditor
        value={p.body || ""}
        onChange={(body) => setDraft({ ...draft, payload: { ...p, body } })}
        placeholder="Текст статьи…"
        minHeight={160}
      />
    </div>
  );
}

function BodyEditor({ draft, setDraft, hideHeading }: { draft: Draft; setDraft: SetDraft; hideHeading?: boolean }) {
  const p = draft.payload as TextPayload;
  return (
    <div className="space-y-3">
      {!hideHeading && <Heading draft={draft} setDraft={setDraft} />}
      <RichTextEditor
        value={p.body || ""}
        onChange={(body) => setDraft({ ...draft, payload: { ...p, body } })}
        placeholder="Текст (можно абзацами, списками, цветом)"
        minHeight={160}
      />
    </div>
  );
}

/* ── картинки ── */

function GalleryEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as GalleryPayload;
  const items = p.items ?? [];
  // обрезка: индексируем картинку, для которой открыт редактор
  const [cropIndex, setCropIndex] = useState<number | null>(null);
  function set(
    i: number,
    patch: Partial<{ url: string; caption: string; originalUrl?: string; cropRect?: { x: number; y: number; w: number; h: number } }>,
  ) {
    setDraft({ ...draft, payload: { ...p, items: items.map((it, j) => (j === i ? { ...it, ...patch } : it)) } });
  }
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      {items.map((it, i) => (
        <div key={i} className="space-y-2 rounded-card border border-hairline p-3">
          {it.url ? <img src={it.url} alt="" className="max-h-56 rounded-lg border border-hairline" /> : <p className="text-sm text-ink-soft">Файл не загружен</p>}
          <div className="flex flex-wrap items-center gap-2">
            <UploadButton accept="image/*" label={it.url ? "Заменить" : "Загрузить картинку"} onUploaded={(m) => set(i, { url: m.url })} />
            {it.url && (
              <button
                type="button"
                onClick={() => setCropIndex(i)}
                className="rounded-lg border border-hairline px-3 py-1.5 text-sm font-semibold text-ink-soft hover:text-ink"
              >
                Обрезать
              </button>
            )}
            {items.length > 1 && <RemoveBtn title="убрать картинку" onClick={() => setDraft({ ...draft, payload: { ...p, items: items.filter((_, j) => j !== i) } })} />}
          </div>
          <RichInput value={it.caption} onChange={(html) => set(i, { caption: html })} placeholder="Подпись (необязательно)" />
        </div>
      ))}
      {items.length < 20 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, items: [...items, { url: "", caption: "" }] } })}>
          + картинка
        </button>
      )}
      {cropIndex !== null && items[cropIndex]?.url && (() => {
        const it = items[cropIndex] as {
          url: string;
          originalUrl?: string;
          cropRect?: { x: number; y: number; w: number; h: number };
        };
        return (
          <ImageCropModal
            url={it.originalUrl ?? it.url}
            initialRect={it.cropRect ?? null}
            onClose={() => setCropIndex(null)}
            onCropped={(url: string, rect) => {
              // режем всегда исходник; рамка запоминается для повторного редактирования
              set(cropIndex, { url, originalUrl: it.originalUrl ?? it.url, cropRect: rect });
            }}
          />
        );
      })()}
    </div>
  );
}

function GifEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as GifPayload;
  const items = p.items ?? [];
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      {items.map((it, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-card border border-hairline p-3">
          {it.url ? <img src={it.url} alt="" className="max-h-40 rounded-lg" /> : <span className="text-sm text-ink-soft">Файл не загружен</span>}
          <UploadButton accept="image/gif,image/*" label="Загрузить гифку" onUploaded={(m) => setDraft({ ...draft, payload: { ...p, items: items.map((x, j) => (j === i ? { url: m.url } : x)) } })} />
          {items.length > 1 && <RemoveBtn title="убрать" onClick={() => setDraft({ ...draft, payload: { ...p, items: items.filter((_, j) => j !== i) } })} />}
        </div>
      ))}
      {items.length < 5 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, items: [...items, { url: "" }] } })}>
          + гифка
        </button>
      )}
    </div>
  );
}

/* ── аудио/видео ── */

function scriptToText(html: string): string {
  return String(html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function AudioEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as AudioPayload;
  const clips = p.clips ?? [];
  const [sttBusy, setSttBusy] = useState<number | null>(null);
  const [sttError, setSttError] = useState("");
  useEffect(() => {
    const cleaned = clips.map((c) => ({ ...c, script: scriptToText(c.script) }));
    if (cleaned.some((c, i) => c.script !== clips[i].script)) {
      setDraft({ ...draft, payload: { ...p, clips: cleaned } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function transcribe(i: number, url: string) {
    if (!url) return;
    setSttError("");
    setSttBusy(i);
    try {
      const res = await api.post<{ text: string }>("/api/ai/transcribe", { url });
      set(i, { script: res.text });
    } catch (e) {
      setSttError(e instanceof Error ? e.message : "не удалось расшифровать");
    } finally {
      setSttBusy(null);
    }
  }
  const set = (i: number, patch: Partial<{ url: string; title: string; script: string; showScript: boolean }>) =>
    setDraft({ ...draft, payload: { ...p, clips: clips.map((c, j) => (j === i ? { ...c, ...patch } : c)) } });
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      {clips.map((c, i) => (
        <div key={i} className="space-y-2 rounded-card border border-hairline p-3">
          {c.url ? <audio controls src={c.url} className="w-full" /> : <p className="text-sm text-ink-soft">Аудио не загружено</p>}
          <div className="flex flex-wrap items-center gap-2">
            <UploadButton accept="audio/*" label={c.url ? "Заменить аудио" : "Загрузить аудио"} onUploaded={(m) => set(i, { url: m.url })} />
            {clips.length > 1 && <RemoveBtn title="убрать аудио" onClick={() => setDraft({ ...draft, payload: { ...p, clips: clips.filter((_, j) => j !== i) } })} />}
          </div>
          <input value={c.title} onChange={(e) => set(i, { title: e.target.value })} placeholder="Название дорожки" className={inp} />
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-ink-soft">Скрипт</span>
            <button type="button" disabled={!c.url || sttBusy !== null} onClick={() => void transcribe(i, c.url)}
              className="rounded-lg border border-hairline bg-white px-3 py-1.5 text-sm font-semibold hover:border-brand disabled:opacity-50">
              {sttBusy === i ? "Расшифровываем…" : "Расшифровать"}
            </button>
          </div>
          <textarea rows={3} value={scriptToText(c.script)} onChange={(e) => set(i, { script: e.target.value })} placeholder="Скрипт (текст аудио)" className={inp} />
          {sttError && sttBusy === null && <p className="text-sm text-danger">{sttError}</p>}
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            <input type="checkbox" checked={c.showScript} onChange={(e) => set(i, { showScript: e.target.checked })} className="h-4 w-4 accent-brand" />
            показывать скрипт ученику
          </label>
        </div>
      ))}
      {clips.length < 10 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, clips: [...clips, { url: "", title: "", script: "", showScript: false }] } })}>
          + аудио
        </button>
      )}
    </div>
  );
}

function VideoEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as VideoPayload;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <input value={p.url} onChange={(e) => setDraft({ ...draft, payload: { ...p, url: e.target.value } })} placeholder="https://youtu.be/…" className={inp} />
      <RichInput wide value={p.label} onChange={(html) => setDraft({ ...draft, payload: { ...p, label: html } })} placeholder="Подпись (необязательно)" />
    </div>
  );
}

function LinkEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as LinkPayload;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <input value={p.url} onChange={(e) => setDraft({ ...draft, payload: { ...p, url: e.target.value } })} placeholder="https://…" className={inp} />
      <RichInput wide value={p.label} onChange={(html) => setDraft({ ...draft, payload: { ...p, label: html } })} placeholder="Текст ссылки" />
    </div>
  );
}

function EmbedEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as EmbedPayload;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <select value={p.provider} onChange={(e) => setDraft({ ...draft, payload: { ...p, provider: e.target.value } })} className={inp}>
        <option value="wordwall">Wordwall</option>
        <option value="learningapps">Learningapps</option>
        <option value="miro">Miro</option>
        <option value="pdf">PDF по ссылке</option>
        <option value="genially">Genially</option>
      </select>
      <input value={p.url} onChange={(e) => setDraft({ ...draft, payload: { ...p, url: e.target.value } })} placeholder="Ссылка на материал (https://…)" className={inp} />
      <RichInput wide value={p.label} onChange={(html) => setDraft({ ...draft, payload: { ...p, label: html } })} placeholder="Подпись (необязательно)" />
    </div>
  );
}

/* ── тесты ── */

function TestEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as TestPayload;
  const a = (draft.answer ?? { correct: [] }) as TestAnswer;
  const [pasteVersion, setPasteVersion] = useState(0);
  const setQ = (i: number, patch: Partial<TestPayload["questions"][number]>) =>
    setDraft({ ...draft, payload: { ...p, questions: p.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) } });

  // Ctrl+V в поле варианта: если в буфере несколько строк — раскладываем их
 // по отдельным вариантам, снимая нумерацию/буквы.
  function pasteOptions(qi: number, text: string) {
    const lines = text
      .replace(/\r/g, "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) =>
        s
          .replace(/^[A-Za-zА-Яа-я]\s*[).:]\s*/, "")
          .replace(/^\d+\s*[).:]\s*/, "")
          .replace(/^\d\uFE0F?\u20E3\s*/, "")
          .replace(/^[-–—•*·]\s*/, "")
          .replace(/[×✕✖]/g, " ")
          .replace(/\s+/g, " ")
          .trim(),
      )
      .filter((s) => s && !/^[×✕✖]+$/.test(s));
    if (lines.length < 2) return;
    setDraft({
      ...draft,
      payload: { ...p, questions: p.questions.map((q, j) => (j === qi ? { ...q, options: lines } : q)) },
      answer: { correct: a.correct.map((x, j) => (j === qi ? [] : x)) },
    });
    // пересоздаём поля: иначе поле, в которое вставили, остаётся с фокусом
    // и показывает старый текст
    setPasteVersion((v) => v + 1);
  }

  const toggle = (qi: number, oi: number) => {
    const cur2 = a.correct[qi] ?? [];
    const next = cur2.includes(oi) ? cur2.filter((x) => x !== oi) : [...cur2, oi];
    setDraft({ ...draft, answer: { correct: a.correct.map((x, j) => (j === qi ? next : x)) } });
  };
  return (
    <div className="space-y-4">
      <Heading draft={draft} setDraft={setDraft} />
      {p.questions.map((q, qi) => (
        <div key={qi} className="space-y-2 rounded-card border border-hairline p-3">
          <div className="flex items-start gap-2">
            <span className="pt-2 text-sm text-ink-soft">{qi + 1}.</span>
            <RichInput wide value={q.prompt} onChange={(prompt) => setQ(qi, { prompt })} placeholder="Вопрос" />
            {p.questions.length > 1 && <RemoveBtn title="убрать вопрос" onClick={() => setDraft({ ...draft, payload: { ...p, questions: p.questions.filter((_, j) => j !== qi) }, answer: { correct: a.correct.filter((_, j) => j !== qi) } })} />}
          </div>
          {q.options.map((opt, oi) => (
            <div key={oi} className="flex items-center gap-2 pl-6">
              <input type="checkbox" checked={(a.correct[qi] ?? []).includes(oi)} onChange={() => toggle(qi, oi)} title="верный вариант" className="h-4 w-4 shrink-0 accent-brand" />
              <RichInput key={`opt-${qi}-${oi}-${pasteVersion}`} value={opt} onChange={(html) => setQ(qi, { options: q.options.map((o, j) => (j === oi ? html : o)) })} placeholder={`Вариант ${oi + 1}`} onPasteText={(text) => pasteOptions(qi, text)} />
              {q.options.length > 2 && <RemoveBtn title="убрать вариант" onClick={() => setQ(qi, { options: q.options.filter((_, j) => j !== oi) })} />}
            </div>
          ))}
          {q.options.length < 12 && (
            <button type="button" className="pl-6 text-sm text-ink-soft hover:text-ink" onClick={() => setQ(qi, { options: [...q.options, ""] })}>+ вариант</button>
          )}
        </div>
      ))}
      {p.questions.length < 50 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, questions: [...p.questions, { prompt: "", options: ["", ""] }] }, answer: { correct: [...a.correct, []] } })}>+ вопрос</button>
      )}
    </div>
  );
}

function TrueFalseEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as TrueFalsePayload;
  const a = (draft.answer ?? { answers: [] }) as TrueFalseAnswer;
  const setA = (i: number, v: string) => setDraft({ ...draft, answer: { answers: a.answers.map((x, j) => (j === i ? v : x)) } });
  return (
    <div className="space-y-4">
      <Heading draft={draft} setDraft={setDraft} />
      <label className="flex items-center gap-2 text-sm text-ink-soft">
        <input type="checkbox" checked={p.notStated} onChange={(e) => setDraft({ ...draft, payload: { ...p, notStated: e.target.checked } })} className="h-4 w-4 accent-brand" />
        добавить вариант «не сказано»
      </label>
      {p.statements.map((s, i) => (
        <div key={i} className="flex items-center gap-2">
          <RichInput value={s.text} onChange={(html) => setDraft({ ...draft, payload: { ...p, statements: p.statements.map((x, j) => (j === i ? { text: html } : x)) } })} placeholder={`Утверждение ${i + 1}`} />
          <select value={a.answers[i] ?? "true"} onChange={(e) => setA(i, e.target.value)} className="shrink-0 rounded-lg border border-hairline px-2 py-2 text-sm">
            <option value="true">верно</option>
            <option value="false">неверно</option>
            {p.notStated && <option value="ns">не сказано</option>}
          </select>
          {p.statements.length > 1 && <RemoveBtn title="убрать" onClick={() => setDraft({ ...draft, payload: { ...p, statements: p.statements.filter((_, j) => j !== i) }, answer: { answers: a.answers.filter((_, j) => j !== i) } })} />}
        </div>
      ))}
      {p.statements.length < 40 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, statements: [...p.statements, { text: "" }] }, answer: { answers: [...a.answers, "true"] } })}>+ утверждение</button>
      )}
    </div>
  );
}

/* ── пропуски ── */

function defaultGap(mode: "enter" | "select") {
  return { options: mode === "select" ? ["вариант 1", "вариант 2"] : null, hint: "" };
}

function ClozeEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as ClozePayload;
  const a = (draft.answer ?? { answers: [] }) as ClozeAnswer;
  // текст задания сразу открыт: учитель выделяет и красит без лишних кликов
  const [showText, setShowText] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState("");

  const answers = Array.from({ length: p.gaps.length }, (_, i) => a.answers[i] ?? [""]);

  function applyRich(html: string) {
    const text = richToGapText(html);
    const count = text.split(GAP).length - 1;
    if (count === 0) {
      setError("Добавьте хотя бы один пропуск: три подчёркивания ___.");
      setDraft({ ...draft, payload: { ...p, text, gaps: [] }, answer: { answers: [] } });
      return;
    }
    setError("");
    const gaps = Array.from({ length: count }, (_, i) => p.gaps[i] ?? defaultGap(p.mode));
    const nextAnswers = Array.from({ length: count }, (_, i) => a.answers[i] ?? (p.mode === "select" ? [gaps[i].options?.[0] || ""] : [""]));
    setDraft({
      payload: { ...p, text, gaps },
      answer: { answers: nextAnswers },
    });
  }

  function addGap() {
    applyRich(`${gapTextToRich(p.text).trimEnd()} ${GAP_MARK}`.trim());
    setShowText(true);
  }

  function removeGap(index: number) {
    const parts = gapTextToRich(p.text).split(/(_{3,})/g);
    const marker = index * 2 + 1;
    if (parts[marker] === undefined) return;
    parts.splice(marker, 1);
    applyRich(parts.join(""));
  }

  function updateAnswer(index: number, values: string[]) {
    const next = Array.from({ length: p.gaps.length }, (_, i) => a.answers[i] ?? [""]);
    next[index] = values.length ? values : [""];
    setDraft({ ...draft, answer: { answers: next } });
  }

  function updateVariant(index: number, variant: number, value: string) {
    const values = [...(answers[index] ?? [""])];
    values[variant] = value;
    updateAnswer(index, values);
  }

  function addVariant(index: number) {
    updateAnswer(index, [...(answers[index] ?? [""]), ""]);
  }

  function removeVariant(index: number, variant: number) {
    const values = (answers[index] ?? [""]).filter((_, i) => i !== variant);
    updateAnswer(index, values.length ? values : [""]);
  }

  function setHint(index: number, hint: string) {
    setDraft({ ...draft, payload: { ...p, gaps: p.gaps.map((g, i) => (i === index ? { ...g, hint } : g)) } });
  }

  function setOption(index: number, optionIndex: number, value: string) {
    const gap = p.gaps[index];
    const options = [...(gap.options ?? [])];
    const old = options[optionIndex] ?? "";
    options[optionIndex] = value;
    const current = answers[index]?.[0] || "";
    const nextAnswers = answers.map((x, i) => (i === index && current === old ? [value] : x));
    setDraft({
      ...draft,
      payload: { ...p, gaps: p.gaps.map((g, i) => (i === index ? { ...g, options } : g)) },
      answer: { answers: nextAnswers },
    });
  }

  function addOption(index: number) {
    const gap = p.gaps[index];
    const options = [...(gap.options ?? []), ""];
    const nextAnswers = answers.map((x, i) => (i === index && !x[0] ? [options[0]] : x));
    setDraft({
      ...draft,
      payload: { ...p, gaps: p.gaps.map((g, i) => (i === index ? { ...g, options } : g)) },
      answer: { answers: nextAnswers },
    });
  }

  function removeOption(index: number, optionIndex: number) {
    const gap = p.gaps[index];
    const options = (gap.options ?? []).filter((_, i) => i !== optionIndex);
    const removed = (gap.options ?? [])[optionIndex];
    const current = answers[index]?.[0] || "";
    const nextAnswers = answers.map((x, i) => {
      if (i !== index) return x;
      if (current !== removed) return x;
      return [options[0] || ""];
    });
    setDraft({
      ...draft,
      payload: { ...p, gaps: p.gaps.map((g, i) => (i === index ? { ...g, options } : g)) },
      answer: { answers: nextAnswers },
    });
  }

  function setMode(mode: "enter" | "select") {
    if (mode === p.mode) return;
    const gaps = p.gaps.map((g, i) => {
      // Варианты не удаляем при переходе в «ввод»: учитель может вернуться
      // назад и должен увидеть свои варианты, а не «вариант 2».
      if (mode === "enter") return { ...g };
      const correct = answers[i]?.[0] || "";
      let options = (g.options ?? []).filter(Boolean);
      if (correct && !options.some((o) => o.toLowerCase() === correct.toLowerCase())) options = [correct, ...options];
      if (options.length < 2) options = [options[0] || correct || "вариант 1", "вариант 2"];
      return { ...g, options };
    });
    const nextAnswers = answers.map((x, i) => {
      const current = x[0] || "";
      if (mode === "enter") return [current];
      const options = gaps[i].options ?? [];
      return [options.find((o) => o.toLowerCase() === current.toLowerCase()) || options[0] || ""];
    });
    setDraft({ payload: { ...p, mode, gaps }, answer: { answers: nextAnswers } });
  }

  return (
    <div className="space-y-4">
      <Heading draft={draft} setDraft={setDraft} />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-soft">Как отвечает ученик:</span>
        <button type="button" onClick={() => setMode("enter")} className={`rounded-full px-3 py-1 text-sm font-semibold ${p.mode === "enter" ? "bg-brand-soft text-brand-strong" : "border border-hairline bg-white"}`}>
          вписывает слово
        </button>
        <button type="button" onClick={() => setMode("select")} className={`rounded-full px-3 py-1 text-sm font-semibold ${p.mode === "select" ? "bg-brand-soft text-brand-strong" : "border border-hairline bg-white"}`}>
          выбирает из списка
        </button>
      </div>

      {showPreview && (
        <div className="rounded-card border border-hairline bg-page p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Так увидят ученики</p>
          <p className="leading-8">
            {p.text.split(GAP).map((seg, i, arr) => (
              <span key={i}>
                <Html html={seg} />
                {i < arr.length - 1 &&
                  (p.mode === "select" ? (
                    <span className="mx-1 inline-flex items-center gap-1 rounded border border-brand bg-white px-2 py-0.5 text-sm text-brand-strong">▾ выбрать</span>
                  ) : (
                    <span className="mx-1 inline-block w-24 border-b-2 border-brand align-baseline" title={p.gaps[i]?.hint || undefined}>&nbsp;</span>
                  ))}
                {i < arr.length - 1 && p.gaps[i]?.hint ? (
                  <span className="ml-1 rounded bg-white px-1.5 py-0.5 text-xs text-ink-soft">подсказка: {p.gaps[i].hint}</span>
                ) : null}
              </span>
            ))}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={small} onClick={() => setShowPreview((v) => !v)}>
          {showPreview ? "Скрыть текст" : "Показать текст"}
        </button>
        <button type="button" className={small} onClick={() => setShowText((v) => !v)}>
          {showText ? "Свернуть текст" : "Изменить текст задания"}
        </button>
        <button type="button" className={small} onClick={addGap}>+ Добавить пропуск</button>
        <span className="text-xs text-ink-soft">Пропусков: {p.gaps.length}</span>
      </div>

      {showText && (
        <div className="space-y-2">
          <p className="text-sm text-ink-soft">
            Пропуск обозначается <code className="rounded bg-page px-1">___</code> (три подчёркивания).
            Выделите текст и покрасьте его — форматирование сохранится у ученика.
          </p>
          <RichTextEditor value={gapTextToRich(p.text)} onChange={applyRich} minHeight={200} />
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="space-y-3">
        {p.gaps.length === 0 && <p className="text-sm text-ink-soft">Пока нет пропусков — нажмите «Добавить пропуск».</p>}
        {p.gaps.map((gap, i) => (
          <div key={i} className="space-y-2 rounded-card border border-hairline p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold">Пропуск {i + 1}</span>
              <button type="button" onClick={() => removeGap(i)} className="text-xs text-ink-soft hover:text-danger">Убрать</button>
            </div>

            {p.mode === "enter" ? (
              <>
                <p className="text-xs font-semibold text-ink-soft">Правильные ответы (можно несколько вариантов):</p>
                {(answers[i] ?? [""]).map((value, variant) => (
                  <div key={variant} className="flex items-center gap-2">
                    <input
                      value={value}
                      onChange={(e) => updateVariant(i, variant, e.target.value)}
                      placeholder="например: went"
                      className={inp}
                    />
                    {(answers[i] ?? [""]).length > 1 && (
                      <RemoveBtn title="убрать вариант" onClick={() => removeVariant(i, variant)} />
                    )}
                  </div>
                ))}
                <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => addVariant(i)}>+ вариант ответа</button>
                <label className="block text-xs font-semibold text-ink-soft">
                  Подсказка (необязательно)
                  <input value={gap.hint ?? ""} onChange={(e) => setHint(i, e.target.value)} placeholder="например: go" className={inp + " mt-1"} />
                </label>
                {!answers[i]?.some((v) => v.trim()) && <p className="text-xs text-danger">Заполните правильный ответ.</p>}
              </>
            ) : (
              <>
                <p className="text-xs font-semibold text-ink-soft">Варианты; отметьте верный:</p>
                {(gap.options ?? []).map((option, optionIndex) => (
                  <div key={optionIndex} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`cloze-${i}`}
                      checked={(answers[i]?.[0] ?? "") === option}
                      onChange={() => updateAnswer(i, [option])}
                      className="h-4 w-4 shrink-0 accent-brand"
                    />
                    <input value={option} onChange={(e) => setOption(i, optionIndex, e.target.value)} placeholder={`Вариант ${optionIndex + 1}`} className={inp} />
                    {(gap.options ?? []).length > 2 && (
                      <RemoveBtn title="убрать вариант" onClick={() => removeOption(i, optionIndex)} />
                    )}
                  </div>
                ))}
                <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => addOption(i)}>+ вариант</button>
                {!answers[i]?.[0] && <p className="text-xs text-danger">Отметьте верный вариант.</p>}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WordBankEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as WordBankPayload;
  const a = (draft.answer ?? { answers: [] }) as WordBankAnswer;
  // текст задания сразу открыт: учитель выделяет и красит без лишних кликов
  const [showText, setShowText] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [newWord, setNewWord] = useState("");
  const [error, setError] = useState("");

  const gapCount = p.text.split(GAP).length - 1;
  const answers = Array.from({ length: gapCount }, (_, i) => a.answers[i] ?? [""]);
  const extraCount = Math.max(Number(p.extraSlots || 0), (a.extras ?? []).length);
  const extras = Array.from({ length: extraCount }, (_, i) => a.extras?.[i] ?? "");

  function commit(nextAnswers: string[][], nextExtras = extras) {
    const slots = nextExtras.length;
    setDraft({
      payload: { ...p, extraSlots: slots || undefined },
      answer: {
        answers: nextAnswers,
        ...(slots ? { extras: nextExtras } : {}),
      },
    });
  }

  function applyRich(html: string) {
    const text = richToGapText(html);
    const count = text.split(GAP).length - 1;
    if (count === 0) {
      setError("Добавьте хотя бы один пропуск: три подчёркивания ___.");
      setDraft({ ...draft, payload: { ...p, text, extraSlots: undefined }, answer: { answers: [] } });
      return;
    }
    setError("");
    const nextAnswers = Array.from({ length: count }, (_, i) => a.answers[i] ?? [p.words[0] || ""]);
    setDraft({
      payload: { ...p, text, extraSlots: extraCount || undefined },
      answer: { answers: nextAnswers, ...(extraCount ? { extras } : {}) },
    });
  }

  function addGap() {
    applyRich(`${gapTextToRich(p.text).trimEnd()} ${GAP_MARK}`.trim());
    setShowText(true);
  }

  function removeGap(index: number) {
    const parts = gapTextToRich(p.text).split(/(_{3,})/g);
    const marker = index * 2 + 1;
    if (parts[marker] === undefined) return;
    parts.splice(marker, 1);
    applyRich(parts.join(""));
  }

  function updateAnswer(index: number, word: string) {
    const next = Array.from({ length: gapCount }, (_, i) => a.answers[i] ?? [""]);
    next[index] = [word];
    commit(next);
  }

  function addExtra() {
    const used = new Set([...answers.map((x) => x[0]), ...extras]);
    const word = p.words.find((w) => !used.has(w));
    if (!word) {
      setError("Сначала добавьте в банк слово, которого нет в пропусках.");
      return;
    }
    setError("");
    commit(answers, [...extras, word]);
  }

  function updateExtra(index: number, word: string) {
    const next = [...extras];
    next[index] = word;
    commit(answers, next);
  }

  function removeExtra(index: number) {
    commit(answers, extras.filter((_, i) => i !== index));
  }

  function addWord() {
    const word = newWord.trim();
    if (!word || p.words.includes(word)) return;
    setDraft({ ...draft, payload: { ...p, words: [...p.words, word] } });
    setNewWord("");
  }

  function removeWord(word: string) {
    const words = p.words.filter((w) => w !== word);
    const nextAnswers = answers.map((x) => (x[0] === word ? [words[0] || ""] : x));
    const nextExtras = extras.filter((w) => w !== word);
    setDraft({
      payload: { ...p, words, extraSlots: nextExtras.length || undefined },
      answer: { answers: nextAnswers, ...(nextExtras.length ? { extras: nextExtras } : {}) },
    });
  }

  return (
    <div className="space-y-4">
      <Heading draft={draft} setDraft={setDraft} />

      <div className="rounded-card border border-hairline bg-page p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Слова для выбора (это увидит ученик)</p>
        <div className="flex flex-wrap gap-2">
          {p.words.map((word) => (
            <span key={word} className="inline-flex items-center gap-1 rounded-lg border border-hairline bg-white px-2.5 py-1 text-sm">
              {word}
              <button type="button" onClick={() => removeWord(word)} className="text-ink-soft/60 hover:text-danger" title="убрать слово">✕</button>
            </span>
          ))}
          {p.words.length === 0 && <span className="text-sm text-ink-soft">Пока пусто</span>}
        </div>
        <div className="mt-2 flex gap-2">
          <input
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addWord(); } }}
            placeholder="Добавить слово в банк"
            className={inp}
          />
          <button type="button" onClick={addWord} className={small}>Добавить</button>
        </div>
        <p className="mt-1 text-xs text-ink-soft">В банке должны быть и верные, и лишние слова.</p>
      </div>

      {showPreview && (
        <div className="rounded-card border border-hairline bg-page p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Так увидят ученики</p>
          <p className="leading-8">
            {p.text.split(GAP).map((seg, i, arr) => (
              <span key={i}>
                <Html html={seg} />
                {i < arr.length - 1 && <span className="mx-1 inline-block min-w-20 rounded border border-dashed border-ink-soft/40 px-2 py-0.5 text-center text-sm text-ink-soft">…</span>}
              </span>
            ))}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={small} onClick={() => setShowPreview((v) => !v)}>
          {showPreview ? "Скрыть текст" : "Показать текст"}
        </button>
        <button type="button" className={small} onClick={() => setShowText((v) => !v)}>
          {showText ? "Свернуть текст" : "Изменить текст задания"}
        </button>
        <button type="button" className={small} onClick={addGap}>+ Добавить пропуск</button>
        <span className="text-xs text-ink-soft">Пропусков: {gapCount}</span>
      </div>

      {showText && (
        <div className="space-y-2">
          <p className="text-sm text-ink-soft">
            Пропуск обозначается <code className="rounded bg-page px-1">___</code>.
            Выделите текст и покрасьте его — форматирование сохранится у ученика.
          </p>
          <RichTextEditor value={gapTextToRich(p.text)} onChange={applyRich} minHeight={200} />
        </div>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}

      <div className="space-y-3">
        {Array.from({ length: gapCount }, (_, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 rounded-card border border-hairline p-3">
            <span className="text-sm font-bold">Пропуск {i + 1}</span>
            <select
              value={answers[i]?.[0] ?? ""}
              onChange={(e) => updateAnswer(i, e.target.value)}
              className="min-w-48 rounded-lg border border-hairline bg-white px-2 py-1.5 text-sm"
            >
              <option value="" disabled hidden>выберите слово</option>
              {p.words.map((word) => <option key={word} value={word}>{word}</option>)}
            </select>
            {answers[i]?.[0] && !p.words.includes(answers[i][0]) && <span className="text-xs text-danger">Этого слова нет в банке</span>}
            {!answers[i]?.[0] && <span className="text-xs text-danger">Выберите слово</span>}
            <button type="button" onClick={() => removeGap(i)} className="text-xs text-ink-soft hover:text-danger">Убрать</button>
          </div>
        ))}
        {gapCount === 0 && <p className="text-sm text-ink-soft">Пока нет пропусков — нажмите «Добавить пропуск».</p>}
      </div>

      <div className="rounded-card border border-hairline bg-page p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Лишние слова</p>
          <span className="text-xs text-ink-soft">Полей: {extraCount}</span>
        </div>
        {extras.map((word, i) => (
          <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold">Лишнее {i + 1}</span>
            <select
              value={word}
              onChange={(e) => updateExtra(i, e.target.value)}
              className="min-w-48 rounded-lg border border-hairline bg-white px-2 py-1.5 text-sm"
            >
              <option value="" disabled hidden>выберите слово</option>
              {p.words.map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
            {word && !p.words.includes(word) && <span className="text-xs text-danger">Этого слова нет в банке</span>}
            {!word && <span className="text-xs text-danger">Выберите слово</span>}
            <RemoveBtn title="убрать поле" onClick={() => removeExtra(i)} />
          </div>
        ))}
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={addExtra}>
          + поле для лишнего слова
        </button>
        <p className="mt-1 text-xs text-ink-soft">Ученик перетащит сюда слова, которых нет в тексте.</p>
      </div>
    </div>
  );
}

/* ── порядок ── */

function OrderEditor({ draft, setDraft, splitWords = false }: { draft: Draft; setDraft: SetDraft; splitWords?: boolean }) {
  const p = draft.payload as OrderPayload;
  const items = p.items ?? [];
  const [bulk, setBulk] = useState("");
  const setItems = (next: string[]) => setDraft({ ...draft, payload: { ...p, items: next }, answer: { order: next.map((_, i) => i) } as OrderAnswer });
  const plain = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const groups = items.map((it) => plain(it).split(" ").filter(Boolean));
  const setGroups = (next: string[][]) => setItems(next.filter((g) => g.length > 0).map((g) => g.join(" ")));
  const mergeGroups = (gi: number) => {
    if (gi < 0 || gi + 1 >= groups.length) return;
    const next = groups.map((g) => [...g]);
    next[gi] = [...next[gi], ...next[gi + 1]];
    next.splice(gi + 1, 1);
    setGroups(next);
  };
  const splitGroup = (gi: number, wi: number) => {
    if (!groups[gi] || wi <= 0 || wi >= groups[gi].length) return;
    const next = groups.map((g) => [...g]);
    const left = next[gi].slice(0, wi);
    const right = next[gi].slice(wi);
    next.splice(gi, 1, left, right);
    setGroups(next);
  };
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      {splitWords && (
        <div className="rounded-card border border-dashed border-hairline bg-page/60 p-3">
          <label className="mb-1 block text-sm font-semibold">Вставить предложение целиком</label>
          <textarea
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            rows={2}
            placeholder="I've started taking accounting classes after work."
            className={inp}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={small}
              onClick={() => {
                const words = bulk.trim().split(/\s+/).filter(Boolean);
                if (words.length < 2 || words.length > 30) return;
                setItems(words);
                setBulk("");
              }}
            >
              Разбить на слова
            </button>
            <span className="text-xs text-ink-soft">Слова можно объединять и снова разделять маркерами ниже.</span>
          </div>
        </div>
      )}
      {groups.length > 0 && (
        <div className="rounded-card border border-hairline bg-page/40 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-soft">Границы блоков</p>
          <div className="flex flex-wrap items-center gap-y-2">
            {groups.map((group, gi) => (
              <span key={gi} className="inline-flex items-center rounded-lg border border-hairline bg-white px-2 py-1 text-sm">
                {group.map((word, wi) => (
                  <span key={wi} className="inline-flex items-center">
                    {wi > 0 && (
                      <button
                        type="button"
                        onClick={() => splitGroup(gi, wi)}
                        title="Разделить здесь"
                        className="mx-0.5 grid h-5 w-5 place-items-center rounded-full text-ink-soft/60 hover:bg-page hover:text-ink"
                      >
                        −
                      </button>
                    )}
                    <span>{word}</span>
                  </span>
                ))}
                {gi + 1 < groups.length && (
                  <button
                    type="button"
                    onClick={() => mergeGroups(gi)}
                    title="Объединить с правым блоком"
                    className="mx-1 grid h-6 w-6 place-items-center rounded-full border border-dashed border-ink-soft/40 text-ink-soft hover:border-brand hover:text-brand"
                  >
                    +
                  </button>
                )}
              </span>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-soft">Минус внутри блока разделяет его, «+» между блоками объединяет.</p>
        </div>
      )}
      <p className="text-sm text-ink-soft">Вводите в правильном порядке — ученик увидит перемешанным.</p>
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-6 text-center text-sm text-ink-soft">{i + 1}.</span>
          <RichInput value={it} onChange={(html) => setItems(items.map((s, j) => (j === i ? html : s)))} placeholder={`Пункт ${i + 1}`} />
          {items.length > 2 && <RemoveBtn title="убрать" onClick={() => setItems(items.filter((_, j) => j !== i))} />}
        </div>
      ))}
      {items.length < 30 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setItems([...items, ""])}>+ пункт</button>
      )}
    </div>
  );
}

/* ── сопоставление ── */

function MatchEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as MatchPayload;
  const setCount = (n: number) => {
    const left = p.left.slice(0, n);
    const right = p.right.slice(0, n);
    while (left.length < n) left.push("");
    while (right.length < n) right.push("");
    setDraft({ payload: { heading: p.heading, left, right }, answer: { pairs: Array.from({ length: n }, (_, i) => [i, i]) } as MatchAnswer });
  };
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <p className="text-sm text-ink-soft">Пары «слева → справа». Правую колонку ученик увидит перемешанной.</p>
      {p.left.map((l, i) => (
        <div key={i} className="flex items-center gap-2">
          <RichInput value={l} onChange={(html) => setDraft({ ...draft, payload: { ...p, left: p.left.map((s, j) => (j === i ? html : s)) } })} placeholder={`Слева ${i + 1}`} />
          <span className="shrink-0 text-ink-soft">→</span>
          <RichInput value={p.right[i] ?? ""} onChange={(html) => setDraft({ ...draft, payload: { ...p, right: p.right.map((s, j) => (j === i ? html : s)) } })} placeholder={`Справа ${i + 1}`} />
          {p.left.length > 2 && <RemoveBtn title="убрать пару" onClick={() => setCount(p.left.length - 1)} />}
        </div>
      ))}
      {p.left.length < 30 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setCount(p.left.length + 1)}>+ пара</button>
      )}
    </div>
  );
}

function ColumnsEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as ColumnsPayload;
  const a = (draft.answer ?? { columns: [] }) as ColumnsAnswer;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <div className="space-y-2">
        {p.columns.map((c, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-6 text-center text-sm text-ink-soft">{i + 1}.</span>
            <RichInput value={c} onChange={(html) => setDraft({ ...draft, payload: { ...p, columns: p.columns.map((s, j) => (j === i ? html : s)) } })} placeholder={`Колонка ${i + 1}`} />
            {p.columns.length > 2 && <RemoveBtn title="убрать колонку" onClick={() => setDraft({ ...draft, payload: { ...p, columns: p.columns.filter((_, j) => j !== i) }, answer: { columns: a.columns.map((x) => (x >= i && x > 0 ? x - 1 : x)) } })} />}
          </div>
        ))}
      </div>
      {p.columns.length < 8 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, columns: [...p.columns, ""] } })}>+ колонка</button>
      )}
      <div className="space-y-2">
        {p.words.map((w, i) => (
          <div key={i} className="flex items-center gap-2">
            <RichInput value={w} onChange={(html) => setDraft({ ...draft, payload: { ...p, words: p.words.map((s, j) => (j === i ? html : s)) } })} placeholder={`Слово ${i + 1}`} />
            <select value={a.columns[i] ?? 0} onChange={(e) => setDraft({ ...draft, answer: { columns: a.columns.map((x, j) => (j === i ? Number(e.target.value) : x)) } })} className="shrink-0 rounded-lg border border-hairline px-2 py-2 text-sm">
              {p.columns.map((c, j) => (
                <option key={j} value={j}>{c || `Колонка ${j + 1}`}</option>
              ))}
            </select>
            {p.words.length > 1 && <RemoveBtn title="убрать слово" onClick={() => setDraft({ ...draft, payload: { ...p, words: p.words.filter((_, j) => j !== i) }, answer: { columns: a.columns.filter((_, j) => j !== i) } })} />}
          </div>
        ))}
      </div>
      {p.words.length < 40 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, words: [...p.words, ""] }, answer: { columns: [...a.columns, 0] } })}>+ слово</button>
      )}
    </div>
  );
}

function WordlistEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as WordlistPayload;
  const words = p.words ?? [];
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      {words.map((w, i) => (
        <div key={i} className="flex items-center gap-2">
          <RichInput value={w.word} onChange={(html) => setDraft({ ...draft, payload: { ...p, words: words.map((x, j) => (j === i ? { ...x, word: html } : x)) } })} placeholder="Слово" />
          <RichInput value={w.translation} onChange={(html) => setDraft({ ...draft, payload: { ...p, words: words.map((x, j) => (j === i ? { ...x, translation: html } : x)) } })} placeholder="Перевод" />
          {words.length > 1 && <RemoveBtn title="убрать" onClick={() => setDraft({ ...draft, payload: { ...p, words: words.filter((_, j) => j !== i) } })} />}
        </div>
      ))}
      {words.length < 200 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, words: [...words, { word: "", translation: "" }] } })}>+ слово</button>
      )}
    </div>
  );
}

function UnscrambleEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as UnscramblePayload;
  const a = (draft.answer ?? { words: [] }) as UnscrambleAnswer;
  const items = p.items ?? [];
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <p className="text-sm text-ink-soft">Слово, подсказка-перевод; ученик собирает слово из перемешанных букв.</p>
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-2">
          <input value={it.word} onChange={(e) => {
            const word = e.target.value;
            setDraft({ payload: { ...p, items: items.map((x, j) => (j === i ? { ...x, word } : x)) }, answer: { words: items.map((x, j) => (j === i ? word : a.words[j] ?? x.word)) } });
          }} placeholder="Слово" className={inp} />
          <input value={it.tip} onChange={(e) => setDraft({ ...draft, payload: { ...p, items: items.map((x, j) => (j === i ? { ...x, tip: e.target.value } : x)) } })} placeholder="Подсказка" className={inp} />
          {items.length > 1 && <RemoveBtn title="убрать" onClick={() => setDraft({ ...draft, payload: { ...p, items: items.filter((_, j) => j !== i) }, answer: { words: a.words.filter((_, j) => j !== i) } })} />}
        </div>
      ))}
      {items.length < 30 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, items: [...items, { word: "", tip: "" }] }, answer: { words: [...a.words, ""] } })}>+ слово</button>
      )}
    </div>
  );
}

function EssayEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as EssayPayload;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <RichTextEditor value={p.prompt} onChange={(prompt) => setDraft({ ...draft, payload: { ...p, prompt } })} placeholder="Что должен написать ученик" minHeight={90} />
      <p className="text-xs text-ink-soft">проверяется учителем вручную</p>
    </div>
  );
}

function VoiceEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as VoicePayload;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <RichTextEditor value={p.prompt} onChange={(prompt) => setDraft({ ...draft, payload: { ...p, prompt } })} placeholder="Что сказать или прочитать" minHeight={80} />
      <label className="flex items-center gap-2 text-sm text-ink-soft">
        лимит записи:
        <input type="number" min={5} max={600} value={p.seconds} onChange={(e) => setDraft({ ...draft, payload: { ...p, seconds: Number(e.target.value) } })} className="w-24 rounded-lg border border-hairline px-2 py-1" />
        сек
      </label>
    </div>
  );
}

/* ── слова к картинкам ── */

function ImagesField({ images, onChange }: { images: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="space-y-2">
      {images.map((url, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2 rounded-card border border-hairline p-2">
          {url ? <img src={url} alt="" className="h-20 w-28 rounded-lg object-cover" /> : <span className="text-sm text-ink-soft">нет файла</span>}
          <UploadButton accept="image/*" label={url ? "Заменить" : "Загрузить"} onUploaded={(m) => onChange(images.map((x, j) => (j === i ? m.url : x)))} />
          {images.length > 1 && <RemoveBtn title="убрать картинку" onClick={() => onChange(images.filter((_, j) => j !== i))} />}
        </div>
      ))}
      {images.length < 20 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => onChange([...images, ""])}>+ картинка</button>
      )}
    </div>
  );
}

function DragWordImageEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as DragWordImagePayload;
  const a = (draft.answer ?? { map: [] }) as DragWordImageAnswer;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <ImagesField images={p.images ?? []} onChange={(images) => setDraft({ ...draft, payload: { ...p, images } })} />
      {(p.words ?? []).map((w, i) => (
        <div key={i} className="flex items-center gap-2">
          <input value={w} onChange={(e) => setDraft({ ...draft, payload: { ...p, words: p.words.map((s, j) => (j === i ? e.target.value : s)) } })} placeholder={`Слово ${i + 1}`} className={inp} />
          <select value={a.map[i] ?? 0} onChange={(e) => setDraft({ ...draft, answer: { map: a.map.map((x, j) => (j === i ? Number(e.target.value) : x)) } })} className="shrink-0 rounded-lg border border-hairline px-2 py-2 text-sm">
            {p.images.map((_, j) => (<option key={j} value={j}>картинка {j + 1}</option>))}
          </select>
          {p.words.length > 1 && <RemoveBtn title="убрать слово" onClick={() => setDraft({ ...draft, payload: { ...p, words: p.words.filter((_, j) => j !== i) }, answer: { map: a.map.filter((_, j) => j !== i) } })} />}
        </div>
      ))}
      {p.words.length < 40 && (
        <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => setDraft({ ...draft, payload: { ...p, words: [...p.words, ""] }, answer: { map: [...a.map, 0] } })}>+ слово</button>
      )}
    </div>
  );
}

function EnterWordImageEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as EnterWordImagePayload;
  const a = (draft.answer ?? { answers: [] }) as EnterWordImageAnswer;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <ImagesField images={p.images ?? []} onChange={(images) => setDraft({ ...draft, payload: { ...p, images } })} />
      {(p.images ?? []).map((_, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="w-24 text-sm text-ink-soft">картинка {i + 1}:</span>
          <input value={(a.answers[i] ?? [""])[0] ?? ""} onChange={(e) => {
            const answers = (a.answers ?? []).map((x, j) => (j === i ? [e.target.value] : x));
            while (answers.length < p.images.length) answers.push([""]);
            setDraft({ ...draft, answer: { answers } });
          }} placeholder="верное слово" className={inp} />
        </div>
      ))}
    </div>
  );
}

function SelectWordImageEditor({ draft, setDraft }: { draft: Draft; setDraft: SetDraft }) {
  const p = draft.payload as SelectWordImagePayload;
  const a = (draft.answer ?? { correct: [] }) as SelectWordImageAnswer;
  return (
    <div className="space-y-3">
      <Heading draft={draft} setDraft={setDraft} />
      <ImagesField images={p.images ?? []} onChange={(images) => setDraft({ ...draft, payload: { ...p, images } })} />
      {(p.items ?? []).map((it, i) => (
        <div key={i} className="space-y-2 rounded-card border border-hairline p-3">
          <span className="text-sm text-ink-soft">картинка {i + 1}: варианты через запятую</span>
          <input value={it.options.join(", ")} onChange={(e) => {
            const options = e.target.value.split(",").map((s) => s.trim());
            setDraft({ ...draft, payload: { ...p, items: p.items.map((x, j) => (j === i ? { options } : x)) } });
          }} className={inp} />
          <select value={a.correct[i] ?? 0} onChange={(e) => setDraft({ ...draft, answer: { correct: a.correct.map((x, j) => (j === i ? Number(e.target.value) : x)) } })} className="rounded-lg border border-hairline px-2 py-2 text-sm">
            {it.options.map((o, j) => (<option key={j} value={j}>{o || `вариант ${j + 1}`}</option>))}
          </select>
        </div>
      ))}
    </div>
  );
}
