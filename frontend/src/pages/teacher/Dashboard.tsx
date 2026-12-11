// Кабинет: дашборд — табы Сегодня/Проверка/Прогресс
// и правая колонка «Требует внимания».
import { useEffect, useState } from "react";
import { BookOpen, ClipboardCheck, Users, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import type { Course, ScheduleSlot, Student } from "../../types";
import ReviewCard from "./ReviewCard";
import { useMe } from "./Layout";

type ReviewItem = {
  id: number;
  studentName: string;
  lessonTitle: string;
  courseTitle: string;
  blockType: string;
  blockPayload: unknown;
  answer: { text?: string };
  createdAt: string;
};

type Tab = "today" | "review" | "progress";

export default function Dashboard() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("today");
  const [reviews, setReviews] = useState<ReviewItem[] | null>(null);
  const [students, setStudents] = useState<Student[] | null>(null);
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [slots, setSlots] = useState<ScheduleSlot[] | null>(null);

  useEffect(() => {
    api.get<ReviewItem[]>("/api/reviews").then(setReviews).catch(() => setReviews([]));
    api.get<Student[]>("/api/students").then(setStudents).catch(() => setStudents([]));
    api.get<Course[]>("/api/courses").then(setCourses).catch(() => setCourses([]));
    api.get<ScheduleSlot[]>("/api/schedule").then(setSlots).catch(() => setSlots([]));
  }, []);

  const today = (slots ?? []).filter((s) => {
    const d = new Date(s.startsAt);
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  });

  const tabs: { id: Tab; label: string }[] = [
    { id: "today", label: "Сегодня" },
    { id: "review", label: "Проверка работ" },
    { id: "progress", label: "Прогресс" },
  ];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">
          С возвращением{me.name ? `, ${me.name}` : ""}!
        </h1>
        <p className="mt-1 text-ink-soft">Курсы, ученики и дела на сегодня.</p>
      </header>

      <div className="flex gap-1 rounded-[10px] bg-white p-1 shadow-[0_1px_2px_rgba(16,35,38,0.05)]">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 rounded-[8px] px-4 py-2 font-semibold transition-colors ${
              tab === t.id ? "bg-brand text-white" : "text-ink-soft hover:bg-brand-soft/60"
            }`}
          >
            {t.label}
            {t.id === "review" && reviews && reviews.length > 0 && (
              <span className="ml-2 rounded-full bg-white/25 px-2 py-0.5 text-xs">
                {reviews.length}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div>
          {tab === "today" && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 sm:gap-4">
                <StatCard to="/t/courses" Icon={BookOpen} value={courses?.length ?? "…"} label="курсов" />
                <StatCard to="/t/students" Icon={Users} value={students?.length ?? "…"} label="учеников" />
                <StatCard
                  to="/t"
                  Icon={ClipboardCheck}
                  value={reviews?.length ?? "…"}
                  label="ждут проверки"
                  onClick={() => setTab("review")}
                />
              </div>
              <div className="rounded-card border border-hairline bg-white p-5">
                <h2 className="font-bold">Занятия сегодня</h2>
                {today.length === 0 ? (
                  <p className="mt-1 text-sm text-ink-soft">
                    На сегодня занятий нет.{" "}
                    <Link to="/t/schedule" className="text-brand-strong hover:underline">
                      Запланировать →
                    </Link>
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {today.map((s) => (
                      <div key={s.id} className="flex items-center gap-3">
                        <span className="w-12 font-bold tabular-nums">
                          {new Date(s.startsAt).toLocaleTimeString("ru-RU", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{s.title}</span>
                        {s.student && <span className="text-sm text-ink-soft">{s.student}</span>}
                        {s.linkUrl && (
                          <a
                            href={s.linkUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-[10px] border border-hairline px-2.5 py-1 text-xs font-semibold hover:border-brand"
                          >
                            ссылка
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {(reviews?.length ?? 0) > 0 && (
                <div className="rounded-card border border-hairline bg-white p-5">
                  <h2 className="font-bold">Работы к проверке</h2>
                  <p className="mt-1 text-sm text-ink-soft">
                    {reviews!.length} ответ(ов) ждут вашей оценки.
                  </p>
                  <button
                    onClick={() => setTab("review")}
                    className="mt-3 rounded-[10px] bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-strong"
                  >
                    К проверке работ →
                  </button>
                </div>
              )}
            </div>
          )}

          {tab === "review" && (
            <div className="space-y-4">
              {reviews === null ? (
                <p className="text-ink-soft">Загружаем…</p>
              ) : reviews.length === 0 ? (
                <EmptyCard text="Непроверенного нет — всё чисто" />
              ) : (
                reviews.map((item) => (
                  <ReviewCard
                    key={item.id}
                    item={item}
                    onDone={(id) => setReviews(reviews.filter((x) => x.id !== id))}
                  />
                ))
              )}
            </div>
          )}

          {tab === "progress" && (
            <div className="space-y-3">
              {students === null ? (
                <p className="text-ink-soft">Загружаем…</p>
              ) : students.length === 0 ? (
                <EmptyCard text="Добавьте учеников — и их прогресс появится здесь." />
              ) : (
                students.slice(0, 8).map((s) => (
                  <Link
                    key={s.id}
                    to={`/t/students/${s.id}`}
                    className="flex items-center justify-between rounded-card border border-hairline bg-white px-5 py-4 hover:border-brand"
                  >
                    <span className="font-semibold">{s.name}</span>
                    <span className="text-sm text-ink-soft">
                      {s.active ? "активен" : "приостановлен"} →
                    </span>
                  </Link>
                ))
              )}
            </div>
          )}
        </div>

        {/* правая колонка */}
        <aside className="space-y-4">
          <div className="rounded-card border border-hairline bg-white p-5">
            <h2 className="font-bold">Требует внимания</h2>
            <div className="mt-3 space-y-3">
              <div>
                <p className="text-sm font-semibold">Ждут проверки</p>
                <p className="text-sm text-ink-soft">
                  {reviews ? (reviews.length ? `${reviews.length} работ` : "Непроверенного нет") : "…"}
                </p>
              </div>
              <button
                onClick={() => setTab("review")}
                className="text-sm font-semibold text-brand-strong hover:underline"
              >
                К проверке работ →
              </button>
            </div>
          </div>
          <div className="rounded-card border border-hairline bg-white p-5">
            <h2 className="font-bold">Резервная копия</h2>
            <p className="mt-1 text-sm text-ink-soft">
              Все курсы, ответы и медиа одним архивом.
            </p>
            <a
              href="/api/export"
              className="mt-3 inline-block rounded-[10px] border border-hairline px-4 py-2 text-sm font-semibold hover:border-brand"
            >
              Скачать ZIP
            </a>
          </div>
        </aside>
      </div>
    </div>
  );
}

function StatCard({
  Icon,
  value,
  label,
  to,
  onClick,
}: {
  Icon: LucideIcon;
  value: number | string;
  label: string;
  to?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <Icon size={20} className="text-brand-strong sm:hidden" /><Icon size={24} className="hidden text-brand-strong sm:block" />
      <div className="mt-1.5 text-lg font-bold sm:mt-2 sm:text-2xl">{value}</div>
      <div className="text-xs text-ink-soft sm:text-sm">{label}</div>
    </>
  );
  const cls =
    "block rounded-card border border-hairline bg-white p-3 text-left hover:border-brand sm:p-5";
  return to ? (
    <Link to={to} className={cls}>
      {inner}
    </Link>
  ) : (
    <button onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

function EmptyCard({ text }: { text: string }) {
  return (
    <div className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
      {text}
    </div>
  );
}
