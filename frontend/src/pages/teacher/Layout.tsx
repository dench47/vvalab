// Каркас кабинета учителя: левый сайдбар 264px,
// проверка сессии через /api/auth/me (401 → api.ts уводит на /login).
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  GraduationCap,
  Home,
  LogOut,
  Menu,
  School,
  Settings as SettingsIcon,
  Users,
  X,
} from "lucide-react";
import { api } from "../../api";
import { useOutsideClick } from "../../lib/useOutsideClick";
import { subscribeTeacher } from "../../events";
import type { Me, NotificationItem, Notifications } from "../../types";
import Assistant from "../../components/teacher/Assistant";

const MeContext = createContext<Me | null>(null);

export function useMe(): Me {
  return useContext(MeContext) as Me;
}

const NAV = [
  { to: "/t", label: "Кабинет", Icon: Home, end: true, badge: "none" },
  { to: "/t/courses", label: "Курсы", Icon: BookOpen, badge: "none" },
  { to: "/t/classes", label: "Классы", Icon: School, badge: "none" },
  { to: "/t/students", label: "Ученики", Icon: Users, badge: "none" },
  { to: "/t/reviews", label: "Проверка", Icon: ClipboardCheck, badge: "none" },
  { to: "/t/settings", label: "Настройки", Icon: SettingsIcon, badge: "none" },
] as const;

export default function TeacherLayout() {
  const [me, setMe] = useState<Me | null>(null);
  const [notes, setNotes] = useState<Notifications>({ newApplications: 0, unreadMessages: 0, homework: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement | null>(null);
  const [userOpen, setUserOpen] = useState(false);
  const userRef = useRef<HTMLDivElement | null>(null);
  useOutsideClick(bellRef, () => setBellOpen(false), bellOpen);
  useOutsideClick(userRef, () => setUserOpen(false), userOpen);
  const [bellItems, setBellItems] = useState<NotificationItem[] | null>(null);
  const { pathname } = useLocation();
  const isLesson =
    pathname.startsWith("/t/lessons/") || /^\/t\/classes\/\d+\/(room|board|homework)/.test(pathname);
  const isClassRoom = /^\/t\/classes\/\d+\/(room|homework)/.test(pathname);
  // ИИ-ассистент — только там, где создаются/редактируются материалы.
  // В уроках и домашках (классная комната) он не нужен и не должен мешать.
  const assistantAllowed =
    pathname === "/t/courses" ||
    pathname.startsWith("/t/courses/") ||
    pathname.startsWith("/t/lessons/");
  const expanded = menuOpen || hoverOpen;
  const nav = useNavigate();

  useEffect(() => {
    api
      .get<Me>("/api/auth/me")
      .then(setMe)
      .catch(() => {});
    const load = () =>
      api
        .get<Notifications>("/api/notifications")
        .then(setNotes)
        .catch(() => {});
    load();
    // мгновенные бейджи: сервер сам толкает события по SSE
    // счётчики в меню обновляем и после прочтения диалога (событие из «Сообщений»)
    const onCounters = () => load();
    window.addEventListener("valschool:counters", onCounters);
    const unsub = subscribeTeacher(load);
    return () => {
      window.removeEventListener("valschool:counters", onCounters);
      unsub();
    };
  }, []);

  function badgeCount(badge: string): number {
    if (badge === "applications") return notes.newApplications;
    if (badge === "messages") return notes.unreadMessages;
    return 0;
  }

  // колокольчик: список уведомлений + отметка о прочтении
  function loadBell() {
    api
      .get<NotificationItem[]>("/api/notifications/list")
      .then(setBellItems)
      .catch(() => {});
  }

  function openBell() {
    const next = !bellOpen;
    setBellOpen(next);
    if (next) loadBell();
  }

  async function markRead(id: number, link?: string) {
    await api.post("/api/notifications/read", { id }).catch(() => {});
    loadBell();
    api.get<Notifications>("/api/notifications").then(setNotes).catch(() => {});
    if (link) {
      setBellOpen(false);
      nav(link);
    }
  }

  async function markAllRead() {
    await api.post("/api/notifications/read-all").catch(() => {});
    loadBell();
    api.get<Notifications>("/api/notifications").then(setNotes).catch(() => {});
  }

  async function logout() {
    try {
      await api.post("/api/auth/logout");
    } finally {
      nav("/?login=1");
    }
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center text-ink-soft">
        Загружаем кабинет…
      </div>
    );
  }

  return (
    <div className="min-h-screen">
   {/* Статичная шапка кабинета. В уроке и классе её нет. */}
      {!isLesson && (
        <header className="fixed inset-x-0 top-0 z-40 h-16 border-b border-hairline bg-white">
          <div className="flex h-full items-center gap-1.5 px-3 sm:gap-2 sm:px-5">
            <button
              onClick={() => setMenuOpen(true)}
              className="rounded-[10px] p-1.5 text-ink-soft hover:bg-page lg:hidden"
              title="меню"
            >
              <Menu size={22} />
            </button>
            <Link to="/t" className="flex items-center pr-1" title="Кабинет">
              <img src="/images/vvlab-mark.png" alt="VVLab" className="h-[26px] w-auto" />
            </Link>
            <div className="ml-auto flex items-center gap-1">
              <div className="relative" ref={bellRef}>
                <button
                  onClick={openBell}
                  title="Уведомления"
                  className={`relative rounded-full p-2 text-ink-soft transition-colors hover:bg-page ${bellOpen ? "bg-page text-ink" : ""}`}
                >
                  <Bell size={20} />
                  {notes.homework > 0 && (
                    <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                      {notes.homework > 99 ? "99+" : notes.homework}
                    </span>
                  )}
                </button>
                {bellOpen && (
                  <div className="absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-xl border border-hairline bg-white shadow-2xl">
                    <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
                      <p className="text-sm font-bold">Уведомления</p>
                      <button onClick={markAllRead} className="text-xs font-semibold text-brand-strong hover:underline">
                        Отметить все как прочитанное
                      </button>
                    </div>
                    <div className="max-h-96 overflow-auto">
                      {bellItems === null && <p className="p-4 text-center text-sm text-ink-soft">Загружаем…</p>}
                      {bellItems !== null && bellItems.length === 0 && (
                        <p className="p-4 text-center text-sm text-ink-soft">Уведомлений нет.</p>
                      )}
                      {(bellItems ?? []).map((n) => (
                        <button
                          key={n.id}
                          onClick={() => markRead(n.id, n.link)}
                          className={`block w-full border-b border-hairline px-3 py-2.5 text-left last:border-0 hover:bg-page ${n.readAt ? "opacity-60" : ""}`}
                        >
                          <p className="flex items-center gap-2 text-sm font-semibold">
                            {!n.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-danger" />}
                            <span className="min-w-0 flex-1 truncate">{n.title}</span>
                          </p>
                          <p className="mt-0.5 text-xs text-ink-soft">{n.text}</p>
                          <p className="mt-1 flex items-center gap-2 text-xs">
                            <span className="font-semibold text-brand-strong">Проверить</span>
                            <span className="text-ink-soft">{new Date(n.createdAt).toLocaleDateString("ru-RU")}</span>
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="relative" ref={userRef}>
                <button
                  onClick={() => setUserOpen((v) => !v)}
                  className="flex items-center gap-1 rounded-full p-0.5 pr-1 hover:bg-page"
                  title="Профиль"
                >
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand-strong">
                    {(me.brandName || me.email || "У").trim().charAt(0).toUpperCase()}
                  </span>
                  <ChevronDown size={14} className="text-ink-soft" />
                </button>
                {userOpen && (
                  <div className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-[14px] border border-hairline bg-white py-1 shadow-xl" onClick={() => setUserOpen(false)}>
                    <div className="border-b border-hairline px-4 py-3">
                      <p className="truncate font-semibold">{me.brandName || "Преподаватель"}</p>
                      <p className="mt-0.5 truncate text-xs text-ink-soft">{me.email}</p>
                    </div>
                    <NavLink to="/t/settings" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-page">
                      <SettingsIcon size={15} /> Настройки
                    </NavLink>
                    <button
                      onClick={logout}
                      className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-danger hover:bg-red-50"
                    >
                      <LogOut size={15} /> Выйти
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
      )}

   {/* На десктопе остаётся узкая иконочная колонка 64px,
          при наведении она разворачивается поверх контента. В уроке её нет. */}
      {!isLesson && (
        <aside
          onMouseEnter={() => setHoverOpen(true)}
          onMouseLeave={() => {
            if (!menuOpen) setHoverOpen(false);
          }}
          className={`fixed bottom-0 top-16 left-0 z-40 flex flex-col border-r border-hairline bg-sidebar transition-[width,transform] duration-200 ${
            menuOpen
              ? "w-[264px] translate-x-0 shadow-2xl"
              : "-translate-x-full lg:translate-x-0"
          } ${
            !menuOpen && expanded ? "lg:w-[288px] lg:shadow-2xl" : !menuOpen ? "lg:w-16" : ""
          }`}
        >
          <nav className="flex-1 space-y-1 overflow-y-auto px-3">
            {NAV.map(({ to, label, Icon, ...rest }) => {
              const count = badgeCount(rest.badge);
              return (
                <NavLink
                  key={to}
                  to={to}
                  end={"end" in rest ? rest.end : false}
                  title={label}
                  onClick={() => { setMenuOpen(false); setHoverOpen(false); }}
                  className={({ isActive }) =>
                    `relative flex items-center rounded-[10px] py-2.5 font-semibold transition-colors ${
                      expanded ? "gap-3 px-3" : "justify-center px-0"
                    } ${
                      isActive
                        ? "bg-brand-soft text-ink"
                        : "text-ink-soft hover:bg-brand-soft/60 hover:text-ink"
                    }`
                  }
                >
                  <Icon size={18} className="shrink-0" />
                  {expanded && <span className="min-w-0 flex-1 truncate">{label}</span>}
                  {count > 0 && (
                    expanded ? (
                      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-bold text-white">
                        {count > 99 ? "99+" : count}
                      </span>
                    ) : (
                      <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-danger" />
                    )
                  )}
                </NavLink>
              );
            })}
          </nav>
          <div className={`border-t border-hairline ${expanded ? "p-3" : "p-2"}`}>
            {expanded && (
              <div className="flex items-center justify-between px-2 py-1">
                <span className="truncate text-sm text-ink-soft">{me.email}</span>
              </div>
            )}
            <button
              onClick={logout}
              title="Выйти"
              className={`flex w-full items-center rounded-[10px] py-2 text-left text-sm font-semibold text-ink-soft hover:bg-brand-soft/60 hover:text-ink ${
                expanded ? "gap-3 px-3" : "justify-center px-0"
              }`}
            >
              <LogOut size={18} />
              {expanded && "Выйти"}
            </button>
          </div>
        </aside>
      )}

      {/* затемнение под мобильным меню */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-30 bg-ink/30 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}

      {/* контент: на десктопе отступ только под узкую колонку 64px; при раскрытии
          панели контент сдвигается, а не остаётся под ней. В уроке — во всю ширину. */}
      <div className={`transition-[padding] duration-200 ${isLesson ? "" : "pt-16"} ${isLesson ? "" : "lg:pl-[288px]"}`}>
        <MeContext.Provider value={me}>
          <main className={isClassRoom ? "w-full" : `mx-auto px-4 py-6 sm:px-6 lg:py-8 ${isLesson ? "max-w-[1680px] lg:px-8" : "max-w-7xl lg:px-10"}`}>
            <Outlet />
          </main>
          {assistantAllowed && <Assistant />}
        </MeContext.Provider>
      </div>
    </div>
  );
}
