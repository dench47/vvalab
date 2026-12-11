// «Выбор шаблона» — страница каталога упражнений урока: плитки с превью,
// Клик → полноэкранная форма упражнения.
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import type { CatalogItem } from "../../components/blocks/catalog";
import { TemplatePicker } from "../../components/blocks/TemplatePicker";
import TemplateForm, { type MakerDraft } from "../../components/blocks/TemplateForm";
import type { Block } from "../../types";
import { api } from "../../api";

export default function Templates() {
  const { id } = useParams();
  const nav = useNavigate();
  const [params] = useSearchParams();
  // откуда пришли: after — блок-якорь вставки (нет = в конец, 0 = в начало),
  // workbook=1 — упражнения для домашки, а не для ленты секций
  const workbook = params.get("workbook") === "1";
  const afterParam = params.get("after");
  const sectionParam = params.get("section");
  const [picked, setPicked] = useState<CatalogItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(drafts: MakerDraft[], extra?: { timeLimitMin?: number }) {
    setBusy(true);
    setError("");
    try {
      let afterID = afterParam === null ? -1 : Number(afterParam);
      for (const d of drafts) {
        const b = await api.post<Block>(`/api/lessons/${id}/blocks`, {
          ...d,
          workbook,
          afterBlockId: afterID,
        });
        afterID = b.id; // следующие — сразу за созданным, порядок сохраняется
      }
      if (extra?.timeLimitMin) {
        // «тест на время» — выставляем лимит уроку (если ещё не задан)
        const lesson = await api.get<{ title: string; published: boolean; timeLimitSec?: number }>(
          `/api/courses/lessons/${id}`,
        );
        if (!(lesson.timeLimitSec ?? 0)) {
          await api.patch(`/api/courses/lessons/${id}`, {
            title: lesson.title,
            published: lesson.published,
            timeLimitSec: extra.timeLimitMin * 60,
          });
        }
      }
      const sectionQuery = !workbook && sectionParam ? `?section=${sectionParam}` : "";
      nav(workbook ? `/t/lessons/${id}?workbook=1` : `/t/lessons/${id}${sectionQuery}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить");
      setBusy(false);
    }
  }

  return (
    <div className="relative min-h-full">
      <div className="mx-auto max-w-5xl px-4 py-5">
        <div className="mb-4 flex items-center gap-3">
          <Link
            to={`/t/lessons/${id}${!workbook && sectionParam ? `?section=${sectionParam}` : ""}`}
            className="flex items-center gap-1.5 rounded-full border border-hairline bg-white px-3.5 py-2 text-sm font-semibold hover:border-brand"
          >
            <ArrowLeft size={15} /> К уроку
          </Link>
          <h1 className="text-2xl font-bold tracking-tight">Выбор шаблона</h1>
        </div>
        <p className="mb-4 max-w-2xl text-sm text-ink-soft">
     Выберите упражнение по картинке. Внутри можно всё поправить под свой урок.
        </p>

        <TemplatePicker onPick={setPicked} />
        {error && <p className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-xl bg-red-50 px-4 py-2 text-sm text-danger">{error}</p>}
      </div>

      {picked && (
        <TemplateForm item={picked} busy={busy} onDone={(d) => save([d])} onCancel={() => setPicked(null)} />
      )}
    </div>
  );
}

