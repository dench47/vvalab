// Настройки: имя/бренд, витрина (главная страница), смена пароля.
import { FormEvent, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { api } from "../../api";
import type { MediaUpload, Me } from "../../types";
import { useMe } from "./Layout";

export default function Settings() {
  const me = useMe();
  const [name, setName] = useState(me.name);
  const [nameSaved, setNameSaved] = useState(false);
  const [brand, setBrand] = useState(me.brandName);
  const [brandSaved, setBrandSaved] = useState(false);

  const [tagline, setTagline] = useState(me.tagline);
  const [about, setAbout] = useState(me.about);
  const [contacts, setContacts] = useState(me.contacts);
  const [photoUrl, setPhotoUrl] = useState(me.photoUrl);
  const [showcaseSaved, setShowcaseSaved] = useState(false);
  const [showcaseBusy, setShowcaseBusy] = useState(false);
  const [showcaseError, setShowcaseError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwError, setPwError] = useState("");

  async function saveBrand(e: FormEvent) {
    e.preventDefault();
    await api.patch("/api/auth/me", { brandName: brand });
    setBrandSaved(true);
    setTimeout(() => setBrandSaved(false), 1500);
  }

  async function saveShowcase(e: FormEvent) {
    e.preventDefault();
    setShowcaseBusy(true);
    setShowcaseError("");
    try {
      await api.patch("/api/auth/me", { tagline, about, contacts, photoUrl });
      setShowcaseSaved(true);
      setTimeout(() => setShowcaseSaved(false), 1500);
    } catch (err) {
      setShowcaseError(err instanceof Error ? err.message : "не удалось сохранить");
    } finally {
      setShowcaseBusy(false);
    }
  }

  async function uploadPhoto(file: File) {
    const form = new FormData();
    form.append("file", file);
    try {
      const m = await api.upload<MediaUpload>("/api/media", form);
      setPhotoUrl(m.url);
    } catch (err) {
      setShowcaseError(err instanceof Error ? err.message : "не удалось загрузить фото");
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setPwMsg("");
    setPwError("");
    try {
      await api.post("/api/auth/password", { current, next });
      setPwMsg("Пароль изменён ✓");
      setCurrent("");
      setNext("");
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "не получилось");
    }
  }

  const inputCls =
    "w-full rounded-[10px] border border-hairline bg-white px-3 py-2 focus:border-brand focus:outline-none";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Настройки</h1>
        <p className="mt-1 text-ink-soft">Аккаунт преподавателя и публичная страница.</p>
      </header>

      <section className="rounded-card border border-hairline bg-white p-6">
        <h2 className="font-bold">Имя</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Как к вам обращаться в кабинете: «С возвращением, Валерия!»
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.patch("/api/auth/me", { name });
            setNameSaved(true);
            setTimeout(() => setNameSaved(false), 1500);
          }}
          className="mt-4 flex gap-2"
        >
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          <button className="shrink-0 rounded-[10px] bg-brand px-4 py-2 font-bold text-white hover:bg-brand-strong">
            {nameSaved ? "Сохранено ✓" : "Сохранить"}
          </button>
        </form>
      </section>

      <section className="rounded-card border border-hairline bg-white p-6">
        <h2 className="font-bold">Имя / бренд</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Показывается на главной странице сайта: «Английский с Валерией».
        </p>
        <form onSubmit={saveBrand} className="mt-4 flex gap-2">
          <input value={brand} onChange={(e) => setBrand(e.target.value)} className={inputCls} />
          <button className="shrink-0 rounded-[10px] bg-brand px-4 py-2 font-bold text-white hover:bg-brand-strong">
            {brandSaved ? "Сохранено ✓" : "Сохранить"}
          </button>
        </form>
        <p className="mt-3 text-sm text-ink-soft">Логин: {me.email}</p>
      </section>

      <section className="rounded-card border border-hairline bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">Витрина — главная страница сайта</h2>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 text-sm font-semibold text-brand-strong hover:underline"
          >
            Открыть витрину <ExternalLink size={14} />
          </a>
        </div>
        <p className="mt-1 text-sm text-ink-soft">
          Это видят все посетители: реклама школы и кнопка «Записаться на занятия».
        </p>
        <form onSubmit={saveShowcase} className="mt-4 space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">
              Слоган (главная фраза под названием)
            </span>
            <input
              value={tagline}
              maxLength={200}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Английский по персональной программе — из любой точки мира"
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">
              О себе (абзацы через Enter)
            </span>
            <textarea
              rows={5}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="Опыт, дипломы, подход, результаты учеников…"
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">
              Контакты (каждый с новой строки)
            </span>
            <textarea
              rows={3}
              value={contacts}
              onChange={(e) => setContacts(e.target.value)}
              placeholder={"Telegram: @nickname\nWhatsApp: +7 …\nEmail: school@mail.ru"}
              className={inputCls}
            />
          </label>
          <div>
            <span className="mb-1 block text-sm font-semibold text-ink-soft">Фото</span>
            <div className="flex flex-wrap items-center gap-3">
              {photoUrl ? (
                <img src={photoUrl} alt="" className="h-20 w-20 rounded-2xl border border-hairline object-cover" />
              ) : (
                <span className="flex h-20 w-20 items-center justify-center rounded-2xl bg-brand-soft/50 text-xs text-ink-soft">
                  нет фото
                </span>
              )}
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadPhoto(f);
                  if (photoInput.current) photoInput.current.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                className="rounded-[10px] border border-hairline bg-white px-3 py-2 text-sm font-semibold hover:border-brand"
              >
                {photoUrl ? "Заменить фото" : "Загрузить фото"}
              </button>
              {photoUrl && (
                <button
                  type="button"
                  onClick={() => setPhotoUrl("")}
                  className="text-sm text-ink-soft hover:text-danger"
                >
                  убрать
                </button>
              )}
            </div>
          </div>
          <button
            disabled={showcaseBusy}
            className="rounded-[10px] bg-brand px-4 py-2 font-bold text-white hover:bg-brand-strong disabled:opacity-50"
          >
            {showcaseBusy ? "Сохраняем…" : showcaseSaved ? "Сохранено ✓" : "Сохранить витрину"}
          </button>
          {showcaseError && <p className="text-sm text-danger">{showcaseError}</p>}
        </form>
      </section>

      <section className="rounded-card border border-hairline bg-white p-6">
        <h2 className="font-bold">Смена пароля</h2>
        <form onSubmit={savePassword} className="mt-4 max-w-md space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">Текущий пароль</span>
            <input
              type="password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">
              Новый пароль (минимум 8 символов)
            </span>
            <input
              type="password"
              required
              minLength={8}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={inputCls}
            />
          </label>
          <button className="rounded-[10px] bg-brand px-4 py-2 font-bold text-white hover:bg-brand-strong">
            Сменить пароль
          </button>
          {pwMsg && <p className="text-sm text-brand-strong">{pwMsg}</p>}
          {pwError && <p className="text-sm text-danger">{pwError}</p>}
        </form>
      </section>
    </div>
  );
}
