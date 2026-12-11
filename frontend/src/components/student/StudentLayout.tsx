// Кабинет ученика: верхняя шапка, левая панель и выход из школы.
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router-dom";
import { BookOpen, ChevronDown, DoorOpen, GraduationCap, Home, LogOut, Settings, X } from "lucide-react";
import { api, ApiError } from "../../api";
import type { StudentOverview } from "../../types";
import {
  AllWordsDialog,
  DictionaryPanel,
  DictionaryToast,
  DuplicateWordDialog,
  useDictionary,
  WordTrainingDialog,
  type DictWord,
} from "../classroom/Dictionary";

const NAV = [
  { to: "", label: "Занятия", Icon: Home, end: true },
  { to: "settings", label: "Настройки", Icon: Settings },
];

export default function StudentLayout() {
  const { token } = useParams();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("");
  const [menu, setMenu] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [invalidLink, setInvalidLink] = useState(false);
  const [dictionaryOpen, setDictionaryOpen] = useState(false);
  const [allWordsOpen, setAllWordsOpen] = useState(false);
  const [trainingWords, setTrainingWords] = useState<DictWord[] | null>(null);
  const [dictToast, setDictToast] = useState<{ word: string; translation: string } | null>(null);
  const [duplicateWord, setDuplicateWord] = useState<string | null>(null);
  const dictToastTimer = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dict = useDictionary("student", token);
  const showDictToast = (word: string, translation: string) => {
    setDictToast({ word, translation });
    if (dictToastTimer.current) window.clearTimeout(dictToastTimer.current);
    dictToastTimer.current = window.setTimeout(() => setDictToast(null), 3500);
  };

  useEffect(() => {
    const loadMe = () =>
      api
        .get<StudentOverview>(`/api/s/${token}/me`)
        .then((x) => {
          setName(x.name);
          setAvatar(x.avatarUrl);
        })
        .catch((e) => {
          if (e instanceof ApiError && e.status === 404) setInvalidLink(true);
        });
    loadMe();
    window.addEventListener("student-profile", loadMe);
    return () => window.removeEventListener("student-profile", loadMe);
  }, [token]);

  useEffect(() => {
    const ping = () => api.post(`/api/s/${token}/presence`).catch(() => {});
    ping();
    const id = window.setInterval(ping, 30000);
    return () => window.clearInterval(id);
  }, [token]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  async function leaveSchool() {
    if (!confirm("Выйти из школы? Учитель увидит вас оффлайн.")) return;
    await api.post(`/api/s/${token}/offline`).catch(() => {});
    nav("/start");
  }

  if (invalidLink) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f5f6f8] px-4">
        <div className="w-full max-w-md rounded-card border border-hairline bg-white p-6 text-center">
          <GraduationCap className="mx-auto mb-3 text-brand" size={34} />
          <h1 className="text-xl font-bold">Ссылка на кабинет устарела</h1>
          <p className="mt-2 text-sm text-ink-soft">
            Похоже, эта ссылка больше не действует (например, её обновил преподаватель).
            Войдите по email и паролю — мы откроем ваш личный кабинет.
          </p>
          <a
            href="/?login=1"
            className="mt-5 inline-flex rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-strong"
          >
            Войти
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f6f8]">
      <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-hairline bg-white px-4 sm:px-6">
        <Link to={`/s/${token}`} className="inline-flex items-center gap-2 font-bold">
          <GraduationCap className="text-brand" size={22} /> vvalab
        </Link>

        <div className="flex items-center gap-1 sm:gap-2">
          <button
            onClick={leaveSchool}
            className="hidden h-9 w-9 place-items-center rounded-full text-ink-soft hover:bg-red-50 hover:text-red-600 sm:grid"
            title="Выйти из школы"
          >
            <LogOut size={18} />
          </button>

          <div className="relative" ref={box}>
            <button
              onClick={() => setMenu((v) => !v)}
              className="flex items-center gap-1.5 rounded-full p-0.5 pr-1.5 hover:bg-page"
            >
              <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-brand-soft text-sm font-bold text-brand-strong">
                {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : (name.trim()[0] || "У").toUpperCase()}
              </span>
              <ChevronDown size={14} className="text-ink-soft" />
            </button>
            {menu && (
              <div className="absolute right-0 top-11 w-64 overflow-hidden rounded-[14px] border border-hairline bg-white py-1 shadow-xl">
                <div className="border-b border-hairline px-4 py-3">
                  <p className="truncate font-semibold">{name || "Ученик"}</p>
                  <p className="mt-0.5 text-xs text-ink-soft">Кабинет ученика</p>
                </div>
                <Link
                  to={`/s/${token}/settings`}
                  onClick={() => setMenu(false)}
                  className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-page"
                >
                  <Settings size={15} /> Настройки
                </Link>
                <button
                  onClick={leaveSchool}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50"
                >
                  <LogOut size={15} /> Выйти из школы
                </button>
              </div>
            )}
          </div>

          <button
            onClick={() => setMobileOpen(true)}
            className="grid h-9 w-9 place-items-center rounded-full text-ink-soft hover:bg-page lg:hidden"
            title="Меню"
          >
            <span className="text-lg">☰</span>
          </button>
        </div>
      </header>

      <div className="flex">
        <aside className="sticky top-16 hidden h-[calc(100vh-56px)] w-20 shrink-0 flex-col items-center gap-1 border-r border-hairline bg-white py-4 lg:flex">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink
              key={label}
              to={to ? `/s/${token}/${to}` : `/s/${token}`}
              end={end}
              title={label}
              className={({ isActive }) =>
                `relative grid h-12 w-12 place-items-center rounded-xl transition ${
                  isActive ? "bg-brand-soft text-brand-strong" : "text-ink-soft hover:bg-page"
                }`
              }
            >
              <Icon size={21} />
            </NavLink>
          ))}
          <button
            onClick={() => setDictionaryOpen(true)}
            title="Словарь"
            className="relative grid h-12 w-12 place-items-center rounded-xl text-ink-soft transition hover:bg-page"
          >
            <BookOpen size={21} />
          </button>
          <div className="mt-auto">
            <button
              onClick={leaveSchool}
              title="Выйти из школы"
              className="grid h-12 w-12 place-items-center rounded-xl text-ink-soft hover:bg-red-50 hover:text-red-600"
            >
              <LogOut size={21} />
            </button>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      {dictionaryOpen && (
        <DictionaryPanel
          dict={dict}
          onClose={() => setDictionaryOpen(false)}
          onAdded={showDictToast}
          onDuplicate={setDuplicateWord}
          onAll={() => setAllWordsOpen(true)}
          onTrain={(wordsToTrain) => setTrainingWords(wordsToTrain)}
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
      {trainingWords && <WordTrainingDialog words={trainingWords} dict={dict} onClose={() => setTrainingWords(null)} />}
      {dictToast && <DictionaryToast word={dictToast.word} translation={dictToast.translation} />}
      {duplicateWord && <DuplicateWordDialog word={duplicateWord} teacher={false} onClose={() => setDuplicateWord(null)} />}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 lg:hidden" onClick={() => setMobileOpen(false)}>
          <div className="h-full w-64 bg-white p-3" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between px-2">
              <span className="font-bold">Кабинет</span>
              <button onClick={() => setMobileOpen(false)} className="rounded p-1 hover:bg-page"><X size={18} /></button>
            </div>
            {NAV.map(({ to, label, Icon, end }) => (
              <NavLink
                key={label}
                to={to ? `/s/${token}/${to}` : `/s/${token}`}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm ${
                    isActive ? "bg-brand-soft font-semibold text-brand-strong" : "text-ink-soft hover:bg-page"
                  }`
                }
              >
                <Icon size={18} /> {label}
              </NavLink>
            ))}
            <button
              onClick={() => { setMobileOpen(false); setDictionaryOpen(true); }}
              className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-ink-soft hover:bg-page"
            >
              <BookOpen size={18} /> Словарь
            </button>
            <button onClick={leaveSchool} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-red-600 hover:bg-red-50">
              <LogOut size={18} /> Выйти из школы
            </button>
            <Link to={`/s/${token}`} onClick={() => setMobileOpen(false)} className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-ink-soft">
              <DoorOpen size={18} /> Мои классы
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
