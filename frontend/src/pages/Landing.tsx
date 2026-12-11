// Витрина VVLab (ред. 2, нояб. 2026): перенос макета vvlab-site.zip
// один в один — главная, страницы курсов, EN/RU. Механика платформы
// не тронута: заявка уходит в /api/public/apply. Контакты из заглушек
// макета ([MESSENGER] и т.п.) заполнены реальными из кабинета.
import { FormEvent, createContext, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import type { PublicTeacher } from "../types";

/* ====== контакты (в макете — заглушки) ====== */
const CONTACTS = {
  messengerUrl: "https://t.me/LeraKholod",
  messengerLabel: "Telegram",
  email: "WhatsApp +7 921 857-71-61",
  whatsappUrl: "https://wa.me/79218577161",
  telegram: "@LeraKholod",
  ieltsNotifyUrl: "#trial",
};

/* ====== контент из макета ====== */
const courses = [
  { slug: "toefl", status: "active", results: "certificates" },
  { slug: "ege", status: "active", results: "certificates" },
  { slug: "business", status: "active", results: "review" },
  { slug: "ielts", status: "soon" },
];

const certificates: Record<string, { image: string; alt?: string; score?: string }[]> = {
  toefl: [],
  ege: [],
};

const reviews: Record<string, { text: string; author: string }[]> = {
  business: [],
};

/* ====== i18n из макета (EN/RU, по умолчанию EN — решение заказчика) ====== */
const dict = {
  en: {
    tagline: "ENGLISH LEARNING PLATFORM",
    trialShort: "Free trial lesson",
    eyebrow: "TOEFL · Russian State Exams · Business English · IELTS",
    h1: "Exam preparation with 15+ years of teaching behind it",
    lead: "I scored 118/120 on the TOEFL myself, and my students pass with strong results. Start with a free 30-minute lesson: we get to know each other, check your level and build your study plan.",
    trialCta: "Book a free trial lesson",
    badge: "TOEFL, my own score",
    stats: [
      ["118/120", "my own TOEFL score"],
      ["C2", "my English level (CEFR)"],
      ["15+ years", "teaching since 2011"],
      ["ETS", "TOEFL courses, completed recently"],
    ],
    chooseExam: "Choose your exam",
    courses: {
      toefl: { title: "TOEFL", desc: "Preparation for the TOEFL iBT, including the 2026 format.", link: "See student results →" },
      ege: { title: "Russian State Exams", desc: "English preparation for the EGE.", link: "See student results →" },
      business: { title: "Business English", desc: "Course for work and professional communication.", link: "Read a student review →" },
      ielts: { title: "IELTS", desc: "Coming soon. Leave your email to hear when the course opens.", link: "Notify me →" },
    },
    courseIntro: {
      toefl: "Preparation for the TOEFL iBT in the 2026 format, by a teacher with a 118/120 score and ETS TOEFL courses.",
      ege: "English preparation for the Russian State Exams (EGE).",
      business: "A course for work and professional communication.",
    },
    back: "← All courses",
    results: "Student results",
    review: "Student review",
    trialTitle: "Your free 30-minute lesson",
    steps: ["1. Get to know each other", "2. Level diagnostic", "3. Your study plan"],
    bookVia: "Book via",
    orWrite: "or write to",
    ctaBand: "Start with a free 30-minute lesson",
    ctaBandBtn: "Book a trial lesson",
    placeholderCert: "[Certificate photo]",
    form: {
      title: "Leave your contacts",
      name: "Your name",
      contact: "Phone, Telegram or WhatsApp",
      note: "Comment (optional)",
      submit: "Send application",
      busy: "Sending…",
      done: "Application sent. We will contact you shortly.",
    },
    login: {
      button: "Log in",
      title: "Welcome back",
      intro: "Sign in to the student dashboard.",
      email: "Email",
      password: "Password",
      continue: "Continue",
    },
  },
  ru: {
    tagline: "ПЛАТФОРМА ДЛЯ ИЗУЧЕНИЯ АНГЛИЙСКОГО",
    trialShort: "Бесплатный пробный урок",
    eyebrow: "TOEFL · ЕГЭ · Business English · IELTS",
    h1: "Подготовка к экзаменам с 15+ годами преподавания за плечами",
    lead: "Я сама сдала TOEFL на 118/120, и мои ученики сдают с сильными результатами. Начните с бесплатного 30-минутного урока: познакомимся, проверим ваш уровень и составим план занятий.",
    trialCta: "Записаться на бесплатный пробный урок",
    badge: "TOEFL, мой результат",
    stats: [
      ["118/120", "мой результат TOEFL"],
      ["C2", "мой уровень английского (CEFR)"],
      ["15+ лет", "преподаю с 2011 года"],
      ["ETS", "курсы по TOEFL, пройдены недавно"],
    ],
    chooseExam: "Выберите экзамен",
    courses: {
      toefl: { title: "TOEFL", desc: "Подготовка к TOEFL iBT, включая формат 2026 года.", link: "Результаты учеников →" },
      ege: { title: "ЕГЭ", desc: "Подготовка к ЕГЭ по английскому языку.", link: "Результаты учеников →" },
      business: { title: "Business English", desc: "Курс для работы и профессионального общения.", link: "Отзыв ученика →" },
      ielts: { title: "IELTS", desc: "Скоро. Оставьте email, и я сообщу об открытии курса.", link: "Сообщить мне →" },
    },
    courseIntro: {
      toefl: "Подготовка к TOEFL iBT в формате 2026 года: преподаватель с результатом 118/120 и курсами ETS по TOEFL.",
      ege: "Подготовка к ЕГЭ по английскому языку.",
      business: "Курс для работы и профессионального общения.",
    },
    back: "← Все курсы",
    results: "Результаты учеников",
    review: "Отзыв ученика",
    trialTitle: "Ваш бесплатный 30-минутный урок",
    steps: ["1. Знакомство", "2. Диагностика уровня", "3. План занятий"],
    bookVia: "Записаться:",
    orWrite: "или напишите на",
    ctaBand: "Начните с бесплатного 30-минутного урока",
    ctaBandBtn: "Записаться на пробный урок",
    placeholderCert: "[Фото сертификата]",
    form: {
      title: "Оставьте контакты",
      name: "Ваше имя",
      contact: "Телефон, Telegram или WhatsApp",
      note: "Комментарий (необязательно)",
      submit: "Отправить заявку",
      busy: "Отправляем…",
      done: "Заявка отправлена. Мы свяжемся с вами в ближайшее время.",
    },
    login: {
      button: "Войти",
      title: "С возвращением",
      intro: "Вход в кабинет ученика.",
      email: "Email",
      password: "Пароль",
      continue: "Продолжить",
    },
  },
};

const LangContext = createContext<{ lang: "en" | "ru"; setLang: (l: "en" | "ru") => void; t: typeof dict.en } | null>(null);

function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<"en" | "ru">("en");
  const t = dict[lang] as typeof dict.en;
  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

const useLang = () => useContext(LangContext)!;

/* ====== роутер из макета: #/ — главная, #/toefl — курс ====== */
const readRoute = () => {
  const h = window.location.hash;
  return h.startsWith("#/") ? h.slice(2) : "";
};

function useRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onChange = () => {
      if (window.location.hash.startsWith("#/")) {
        setRoute(readRoute());
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

/* ====== компоненты макета ====== */

function Logo() {
  const { t } = useLang();
  return (
    <a className="logo" href="#/" aria-label="VVLab — home">
      <span className="logo-row">
        <span className="logo-word">VVLab</span>
        <svg width="30" height="36" viewBox="0 0 20 24" fill="none" stroke="#5B8CFF" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
          <path d="M5 11 L8 3" />
          <path d="M8 13 L17 10" />
          <path d="M6 17 L13 21" />
        </svg>
      </span>
      <span className="logo-tag">{t.tagline}</span>
    </a>
  );
}

function Header({ onLogin }: { onLogin: () => void }) {
  const { lang, setLang, t } = useLang();
  return (
    <header className="wrap header">
      <Logo />
      <div className="header-actions">
        <span className="lang" role="group" aria-label="Language">
          <button type="button" className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
          {" / "}
          <button type="button" className={lang === "ru" ? "on" : ""} onClick={() => setLang("ru")}>RU</button>
        </span>
        <button className="btn" type="button" onClick={onLogin}>
          {t.login.button}
        </button>
      </div>
    </header>
  );
}

function Hero() {
  const { t } = useLang();
  return (
    <section className="wrap hero">
      <div className="hero-text">
        <p className="eyebrow">{t.eyebrow}</p>
        <h1>{t.h1}</h1>
        <p className="lead">{t.lead}</p>
        <div><a className="btn" href="#trial">{t.trialCta}</a></div>
      </div>
      <div className="hero-photo">
        <div className="hero-plate" />
        <img src="/images/teacher-photo.jpg" alt="VVLab teacher portrait" />
        <div className="hero-badge">
          <strong>118/120</strong>
          <span>{t.badge}</span>
        </div>
      </div>
    </section>
  );
}

function Stats() {
  const { t } = useLang();
  return (
    <section className="stats">
      <div className="wrap stats-inner">
        {t.stats.map(([value, label]) => (
          <div key={value}>
            <h2>{value}</h2>
            <div className="stats-label">{label}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Courses() {
  const { t } = useLang();
  return (
    <section className="wrap courses">
      <h2>{t.chooseExam}</h2>
      <div className="grid">
        {courses.map((c) => {
          const copy = t.courses[c.slug as keyof typeof t.courses];
          const soon = c.status === "soon";
          return (
            <article key={c.slug} className={"card" + (soon ? " card-soon" : "")}>
              <h3>{copy.title}</h3>
              <p>{copy.desc}</p>
              <a className="card-link" href={soon ? CONTACTS.ieltsNotifyUrl : `#/${c.slug}`}>{copy.link}</a>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Trial() {
  const { t } = useLang();
  return (
    <section id="trial" className="trial">
      <div className="wrap trial-inner">
        <h2>{t.trialTitle}</h2>
        <ol className="steps">
          {t.steps.map((s) => <li key={s}><h3>{s}</h3></li>)}
        </ol>
        <p>
          <a className="btn" href={CONTACTS.messengerUrl}>{t.bookVia} {CONTACTS.messengerLabel}</a>
          <span className="muted-inline">
          {t.orWrite}{" "}
          <a href={CONTACTS.whatsappUrl} target="_blank" rel="noreferrer" className="underline">
            {CONTACTS.email.replace(/^WhatsApps+/, "")}
          </a>
        </span>
        </p>
        <ApplyForm />
      </div>
    </section>
  );
}

/* форма заявки: прежняя механика /api/public/apply */
function ApplyForm() {
  const { t } = useLang();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/api/public/apply", { name, contact, note });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "error");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return <p className="apply-done">{t.form.done}</p>;
  }

  return (
    <form className="apply-card" onSubmit={submit}>
      <strong>{t.form.title}</strong>
      <label>
        {t.form.name}
        <input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t.form.contact}
        <input required maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="+7 … / @nickname" />
      </label>
      <label>
        {t.form.note}
        <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button className="btn" disabled={busy}>{busy ? t.form.busy : t.form.submit}</button>
      {error && <p style={{ margin: 0, color: "#d5382e", fontSize: 13 }}>{error}</p>}
    </form>
  );
}

function Footer() {
  return (
    <footer className="wrap footer">
      © VVLab ·{" "}
      <a href={CONTACTS.messengerUrl} target="_blank" rel="noreferrer" className="underline">
        Telegram
      </a>{" "}
      ·{" "}
      <a href={CONTACTS.whatsappUrl} target="_blank" rel="noreferrer" className="underline">
        WhatsApp {CONTACTS.telegram.replace(/^WhatsApps+/, "")}
      </a>
    </footer>
  );
}

function Home() {
  return (
    <>
      <Hero />
      <Stats />
      <Courses />
      <Trial />
    </>
  );
}

function Course({ slug }: { slug: string }) {
  const { t } = useLang();
  const course = courses.find((c) => c.slug === slug && c.status === "active");
  if (!course) {
    return (
      <section className="wrap page">
        <a className="back" href="#/">{t.back}</a>
      </section>
    );
  }
  const copy = t.courses[slug as keyof typeof t.courses];
  const certs = certificates[slug] ?? [];
  const review = (reviews[slug] ?? [])[0];

  return (
    <>
      <section className="wrap page">
        <a className="back" href="#/">{t.back}</a>
        <h1>{copy.title}</h1>
        <p className="lead">{t.courseIntro[slug as keyof typeof t.courseIntro]}</p>
      </section>

      <section className="wrap results">
        {course.results === "certificates" ? (
          <>
            <h2>{t.results}</h2>
            <div className="grid">
              {certs.length > 0
                ? certs.map((c, i) => (
                    <figure key={i} className="cert">
                      <img src={c.image} alt={c.alt ?? ""} loading="lazy" />
                      {c.score && <figcaption>{c.score}</figcaption>}
                    </figure>
                  ))
                : Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="ph">{t.placeholderCert} {i + 1}</div>
                  ))}
            </div>
          </>
        ) : (
          <>
            <h2>{t.review}</h2>
            {review ? (
              <blockquote className="review">
                <p>{review.text}</p>
                <footer>{review.author}</footer>
              </blockquote>
            ) : (
              <div className="ph ph-review">[Review]</div>
            )}
          </>
        )}
      </section>

      <section className="band">
        <div className="wrap band-inner">
          <h2>{t.ctaBand}</h2>
          <a className="btn" href={CONTACTS.messengerUrl}>{t.ctaBandBtn}</a>
        </div>
      </section>
    </>
  );
}

/* диалог входа: «Продолжить» ведёт на настоящий вход ученика /start */
function LoginModal({ onClose }: { onClose: () => void }) {
  const { t } = useLang();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="login-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="login-card" role="dialog" aria-modal="true" aria-labelledby="login-title">
        <button className="login-close" type="button" onClick={onClose} aria-label="Close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6 L18 18" />
            <path d="M18 6 L6 18" />
          </svg>
        </button>
        <span className="logo-row" aria-hidden="true">
          <span className="logo-word">VVLab</span>
          <svg width="24" height="29" viewBox="0 0 20 24" fill="none" stroke="#5B8CFF" strokeWidth="2.8" strokeLinecap="round">
            <path d="M5 11 L8 3" />
            <path d="M8 13 L17 10" />
            <path d="M6 17 L13 21" />
          </svg>
        </span>
        <h2 id="login-title">{t.login.title}</h2>
        <p className="login-intro">{t.login.intro}</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            nav("/start");
          }}
        >
          <label htmlFor="login-email">{t.login.email}</label>
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
          <label htmlFor="login-password">{t.login.password}</label>
          <input
            id="login-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            minLength={1}
            required
          />
          <button className="btn" type="submit">{t.login.continue}</button>
        </form>
      </div>
    </div>
  );
}

export default function Landing() {
  const route = useRoute();
  const [, setT] = useState<PublicTeacher | null>(null);
  const nav = useNavigate();

  useEffect(() => {
    api.get<PublicTeacher>("/api/public/brand").then(setT).catch(() => setT(null));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("login") === "1") nav("/login", { replace: true });
  }, [nav]);

  return (
    <div className="vv2">
      <LangProvider>
        <Header onLogin={() => nav("/start")} />
        <main>{route ? <Course slug={route} /> : <Home />}</main>
        <Footer />
      </LangProvider>
    </div>
  );
}
