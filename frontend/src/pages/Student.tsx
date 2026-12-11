// Вход ученика в школу: «Мои классы».
// Никаких простыней с уроками и заданиями на главной.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, DoorOpen, Users } from "lucide-react";
import { api } from "../api";
import { subscribeStudent } from "../events";
import type { Class, ClassHomework } from "../types";

const BG = ["bg-[#dff7f7]", "bg-[#fde2dd]", "bg-[#e6f7e8]", "bg-[#e8e4ff]", "bg-[#fff3d6]"];

export default function StudentHome() {
  const { token } = useParams();
  const [classes, setClasses] = useState<Class[]>([]);
  const [homework, setHomework] = useState<Record<number, ClassHomework[]>>({});
  const [error, setError] = useState("");

  const load = async () => {
    const list = await api.get<Class[]>(`/api/s/${token}/classes`);
    setClasses(list);
    const pairs = await Promise.all(
      list.map(async (c) => {
        try {
          return [c.id, await api.get<ClassHomework[]>(`/api/s/${token}/classes/${c.id}/homework`)] as const;
        } catch {
          return [c.id, []] as const;
        }
      }),
    );
    setHomework(Object.fromEntries(pairs));
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
    return subscribeStudent(token!, (kind) => {
      if (kind === "homework") load().catch(() => {});
    });
  }, [token]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <section className="rounded-[20px] bg-white p-5 sm:p-7">
          <h1 className="text-2xl font-bold tracking-tight">Мои классы</h1>

          {error && <p className="mt-3 rounded-card bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          <div className="mt-5 space-y-3">
            {classes.map((c, i) => {
              const pending = (homework[c.id] ?? []).filter(
                (h) => h.status === "assigned" || h.status === "revision",
              ).length;
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center gap-4 rounded-[14px] border border-hairline bg-white p-4"
                >
                  <div className={`grid h-24 w-24 shrink-0 place-items-center rounded-[12px] ${BG[i % BG.length]}`}>
                    <span className="text-4xl font-light text-ink/50">
                      {c.name.trim()[0]?.toUpperCase() || "К"}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-semibold">{c.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        {c.kind === "group" ? "Групповые уроки" : c.kind === "marathon" ? "Марафон" : "Индивидуальные уроки"}
                      </span>
                      {pending > 0 && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          ДЗ: {pending}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 truncate text-sm text-ink-soft">
                      След. урок: {c.pinnedLessonTitle || "Нет предстоящих уроков"}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden rounded-full bg-page px-3 py-1.5 text-xs font-semibold text-ink-soft sm:inline">
                      Расписание
                    </span>
                    {c.pinnedLessonId ? (
                      <Link
                        to={`/s/${token}/classes/${c.id}/room`}
                        className="inline-flex items-center gap-1.5 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
                      >
                        <DoorOpen size={15} /> Войти в класс
                      </Link>
                    ) : (
                      <span className="rounded-full bg-page px-3 py-1.5 text-xs text-ink-soft">ждём урок</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {classes.length === 0 && !error && (
            <div className="mt-5 grid place-items-center rounded-[14px] border border-hairline bg-[#fafbfc] py-20 text-center">
              <Users className="text-ink-soft" size={36} />
              <p className="mt-3 text-sm text-ink-soft">У вас нет классов для обучения</p>
              <p className="mt-1 flex items-center gap-1 text-xs text-ink-soft/70">
                Попросите преподавателя добавить вас в класс <ArrowRight size={12} />
              </p>
            </div>
          )}
        </section>
      </main>
  );
}
