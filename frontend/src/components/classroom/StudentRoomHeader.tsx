// Шапка комнаты ученика. Одна и та же в уроке и в домашней работе:
// при переходе в ДЗ шапка не должна меняться (жалоба 26.11.2026).
import { type ReactNode, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarDays, ChevronDown, LogOut, Timer, X } from "lucide-react";
import type { ClassHomework, ClassRoomData } from "../../types";
import { useOutsideClick } from "../../lib/useOutsideClick";

type Props = {
  data: ClassRoomData;
  token?: string;
  tab: "lesson" | "homework";
  timerLeft?: number;
  homeworkHref: string;
  studentHw?: ClassHomework | null;
  studentHwNew?: boolean;
  onOpenPicker?: () => void;
  onLessonClick?: () => void;
  onHomeworkClick?: () => void;
};

function ClassMenuItem({ icon, href, children }: { icon: ReactNode; href: string; children: ReactNode }) {
  return (
    <a href={href} className="flex items-center gap-2.5 px-4 py-2.5 text-left font-semibold text-ink hover:bg-page">
      {icon} {children}
    </a>
  );
}

export default function StudentRoomHeader({
  data,
  token,
  tab,
  timerLeft = 0,
  homeworkHref,
  studentHw,
  studentHwNew,
  onOpenPicker,
  onLessonClick,
  onHomeworkClick,
}: Props) {
  const nav = useNavigate();
  const [lessonInfoOpen, setLessonInfoOpen] = useState(false);
  const [usersOpen, setUsersOpen] = useState(false);
  const [classMenuOpen, setClassMenuOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const lessonInfoRef = useRef<HTMLDivElement | null>(null);
  const usersRef = useRef<HTMLDivElement | null>(null);
  const classMenuRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(lessonInfoRef, () => setLessonInfoOpen(false), lessonInfoOpen);
  useOutsideClick(usersRef, () => setUsersOpen(false), usersOpen);
  useOutsideClick(classMenuRef, () => setClassMenuOpen(false), classMenuOpen);

  // профиль учителя приходит в комнате класса (data.teacher), отдельного API ученику не нужно
  const roomTeacher = (data as { teacher?: { id?: number; name?: string; brandName?: string; email?: string } }).teacher;
  const teacher = roomTeacher
    ? { id: roomTeacher.id, brandName: roomTeacher.brandName || roomTeacher.name, email: roomTeacher.email }
    : null;
  const teacherInRoom = (data.class as { teacherInRoom?: boolean }).teacherInRoom === true;

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-40 border-b border-hairline bg-white">
        <div className="flex h-16 items-center px-4 sm:px-6">
          <a href={token ? `/s/${token}` : "/s"} title="Кабинет" className="flex w-[264px] shrink-0 items-center">
            <img src="/images/vvlab-mark.png" alt="VVLab" className="h-[26px] w-auto" />
          </a>
          {onOpenPicker && (
            <button
              onClick={onOpenPicker}
              className="rounded-[10px] bg-page px-5 py-1.5 text-sm font-semibold text-ink-soft hover:text-ink"
            >
              Другой урок
            </button>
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
                  <span className="grid h-14 w-10 place-items-center rounded-[6px] bg-brand-soft text-sm font-black text-brand-strong">
                    {data.lesson.title.trim()[0]?.toUpperCase()}
                  </span>
                  <span className="min-w-0 truncate text-[15px] font-semibold">{data.lesson.title}</span>
                </div>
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
              onClick={() => {
                if (tab === "lesson") return;
                if (onLessonClick) onLessonClick();
                else nav(`/s/${token}/classes/${data.class.id}/room`);
              }}
              className={`-mb-[1px] flex h-16 items-center border-b-2 text-[18px] font-medium transition-colors ${
                tab === "lesson" ? "border-[#22b7e8] text-ink" : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              Урок
            </button>
            {tab === "homework" ? (
              <span className="-mb-[1px] flex h-16 items-center gap-2 border-b-2 border-[#22b7e8] text-[18px] font-medium text-ink">
                Домашняя работа
              </span>
            ) : (
              <a
                href={homeworkHref}
                onClick={() => {
                  if (studentHw) {
                    window.localStorage.setItem(`hw-new-${studentHw.id}`, (studentHw.blockIds ?? []).join(","));
                  }
                  onHomeworkClick?.();
                }}
                className="-mb-[1px] flex h-16 items-center gap-2 border-b-2 border-transparent text-[18px] font-medium text-ink-soft hover:text-ink"
              >
                Домашняя работа
                {studentHwNew && (
                  <span className="rounded-full bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">Новое</span>
                )}
              </a>
            )}
          </div>
          {timerLeft > 0 && (
            <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold tabular-nums text-amber-900">
              <Timer size={13} />
              {Math.floor(timerLeft / 60)}:{String(timerLeft % 60).padStart(2, "0")}
            </span>
          )}

          <div className="ml-auto flex items-center gap-2">
            <div className="relative" ref={usersRef}>
              <button onClick={() => setUsersOpen((v) => !v)} className="flex -space-x-2" title="Пользователи класса">
                {teacherInRoom && (
                  <span className="relative z-10 grid h-9 w-9 place-items-center rounded-full border-2 border-white bg-[#e6f8fe] text-sm font-black text-[#0e7490]">
                    {(teacher?.brandName || teacher?.email || "П").trim().charAt(0).toUpperCase()}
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
                          {(teacher?.brandName || teacher?.email || "П").trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold">{teacher?.brandName || "Преподаватель"}</p>
                          <p className="flex items-center gap-2 text-xs text-ink-soft">
                            <span className="rounded bg-page px-1.5 py-0.5 font-semibold">ID {teacher?.id ?? ""}</span>
                            <span className="truncate">{teacher?.email}</span>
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
                </div>
              )}
            </div>

            <div className="relative" ref={classMenuRef}>
              <button
                onClick={() => setClassMenuOpen((v) => !v)}
                className="flex items-center gap-1 rounded-[10px] px-2 py-1.5 hover:bg-page"
                title={data.class.name}
              >
                <span className="grid h-7 w-7 place-items-center rounded-[8px] bg-[#ffe3dc] text-xs font-black text-[#c2410c]">
                  {(data.class.name.trim()[0] || "К").toUpperCase()}
                </span>
                <ChevronDown size={16} className={`text-ink-soft transition-transform ${classMenuOpen ? "rotate-180" : ""}`} />
              </button>
              {classMenuOpen && (
                <div className="absolute right-0 top-11 z-50 w-[266px] overflow-hidden rounded-[14px] border border-hairline bg-white py-2 text-sm shadow-2xl">
                  <ClassMenuItem icon={<CalendarDays size={17} />} href={token ? `/s/${token}` : "/s"}>
                    Расписание уроков
                  </ClassMenuItem>
                  <div className="my-1.5 h-px bg-hairline" />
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
                  href={token ? `/s/${token}` : "/s"}
                  className="rounded-[10px] bg-[#57d2f7] px-8 py-2.5 text-sm font-bold text-white hover:bg-[#22b7e8]"
                >
                  Выйти
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
