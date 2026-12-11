// Настройки ученика: профиль, аватар, контакты и личная ссылка.
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Camera, Check, Copy, Link2, Phone, Save, Trash2 } from "lucide-react";
import { api } from "../api";
import type { PublicTeacher, StudentOverview } from "../types";

export default function StudentSettings() {
  const { token } = useParams();
  const [teacher, setTeacher] = useState<PublicTeacher | null>(null);
  const [me, setMe] = useState<StudentOverview | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [avatar, setAvatar] = useState("");
  const [copied, setCopied] = useState("");
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [oldPass, setOldPass] = useState("");
  const [newPass, setNewPass] = useState("");
  const [passNote, setPassNote] = useState("");
  const [origin, setOrigin] = useState("");
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    api.get<PublicTeacher>(`/api/s/${token}/info`).then(setTeacher).catch(() => {});
    api
      .get<StudentOverview>(`/api/s/${token}/me`)
      .then((x) => {
        setMe(x);
        setName(x.name);
        setEmail(x.email);
        setPhone(x.phone);
        setAvatar(x.avatarUrl);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  function copy(label: string, value: string) {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(""), 1500);
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const upd = await api.patch<{ name: string; email: string; phone: string }>(
        `/api/s/${token}/profile`,
        { name: name.trim(), email: email.trim(), phone: phone.trim() },
      );
      setName(upd.name);
      setEmail(upd.email);
      setPhone(upd.phone);
      setSaved(true);
      window.dispatchEvent(new Event("student-profile"));
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось сохранить");
    } finally {
      setBusy(false);
    }
  }

  async function upload(f: File | null) {
    if (!f) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.append("file", f);
    try {
      const r = await api.upload<{ avatarUrl: string }>(`/api/s/${token}/avatar`, form);
      setAvatar(r.avatarUrl);
      setMe((m) => (m ? { ...m, avatarUrl: r.avatarUrl } : m));
      window.dispatchEvent(new Event("student-profile"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось загрузить фото");
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  async function removeAvatar() {
    setBusy(true);
    try {
      await api.del(`/api/s/${token}/avatar`);
      setAvatar("");
      setMe((m) => (m ? { ...m, avatarUrl: "" } : m));
      window.dispatchEvent(new Event("student-profile"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "не удалось удалить фото");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <h1 className="text-2xl font-bold tracking-tight">Настройки</h1>
      {error && <p className="rounded-card bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <section className="rounded-card border border-hairline bg-white p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full bg-brand-soft text-2xl font-bold text-brand-strong">
            {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : (name.trim()[0] || "У").toUpperCase()}
          </div>
          <div>
            <p className="font-bold">Фото профиля</p>
            <p className="mt-0.5 text-xs text-ink-soft">JPG, PNG, WEBP или GIF, до 8 МБ.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => file.current?.click()}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-card bg-brand px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Camera size={15} /> {avatar ? "Заменить фото" : "Загрузить фото"}
              </button>
              {avatar && (
                <button
                  type="button"
                  onClick={removeAvatar}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-card border border-hairline px-3 py-2 text-sm font-semibold text-ink-soft hover:text-red-600"
                >
                  <Trash2 size={15} /> Удалить
                </button>
              )}
              <input
                ref={file}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => upload(e.target.files?.[0] ?? null)}
              />
            </div>
          </div>
        </div>
      </section>

      <form onSubmit={save} className="space-y-4 rounded-card border border-hairline bg-white p-5">
        <h2 className="font-bold">Личные данные</h2>
        <label className="block">
          <span className="text-sm font-semibold">Имя</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={120}
            className="mt-1 w-full rounded-card border border-hairline px-3 py-2.5 outline-none focus:border-brand"
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1 w-full rounded-card border border-hairline px-3 py-2.5 outline-none focus:border-brand"
          />
        </label>
        <label className="block">
          <span className="text-sm font-semibold">Телефон</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+7 900 000-00-00"
            className="mt-1 w-full rounded-card border border-hairline px-3 py-2.5 outline-none focus:border-brand"
          />
        </label>
        <div className="flex items-center gap-3">
          <button
            disabled={busy || !name.trim()}
            className="inline-flex items-center gap-1.5 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <Save size={15} /> Сохранить
          </button>
          {saved && <span className="inline-flex items-center gap-1 text-sm text-emerald-700"><Check size={15} /> Сохранено</span>}
        </div>
      </form>

      <section className="rounded-card border border-hairline bg-white p-5">
        <h2 className="font-bold">Вход в аккаунт</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Логин — ваша почта{me?.email ? `: ${me.email}` : ""}. Пароль можно сменить здесь.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input
            type="password"
            value={oldPass}
            onChange={(e) => setOldPass(e.target.value)}
            placeholder="Старый пароль"
            className="rounded-card border border-hairline px-3 py-2.5 outline-none focus:border-brand"
          />
          <input
            type="password"
            value={newPass}
            onChange={(e) => setNewPass(e.target.value)}
            placeholder="Новый пароль (мин. 6)"
            className="rounded-card border border-hairline px-3 py-2.5 outline-none focus:border-brand"
          />
        </div>
        <div className="mt-2 flex items-center gap-3">
          <button
            onClick={async () => {
              setPassNote("");
              try {
                await api.post(`/api/s/${token}/password`, { old: oldPass, new: newPass });
                setPassNote("Пароль изменён");
                setOldPass("");
                setNewPass("");
              } catch (err) {
                setPassNote(err instanceof Error ? err.message : "не удалось сменить пароль");
              }
            }}
            disabled={!oldPass || newPass.length < 6}
            className="inline-flex items-center gap-1.5 rounded-card bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            Сменить пароль
          </button>
          {passNote && <span className="text-sm text-ink-soft">{passNote}</span>}
        </div>
      </section>

      <section className="rounded-card border border-hairline bg-white p-5">
        <h2 className="font-bold">Как зайти в кабинет</h2>
        <p className="mt-1 text-sm text-ink-soft">Сохраните — пригодится на новом устройстве.</p>
        <div className="mt-4 flex flex-col gap-2 rounded-card border border-hairline bg-page p-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Личная ссылка</p>
            <p className="mt-0.5 truncate text-sm font-medium">{origin}/s/{token}</p>
          </div>
          <button
            type="button"
            onClick={() => copy("link", `${origin}/s/${token}`)}
            className="flex shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-hairline bg-white px-3 py-2 text-sm font-semibold hover:border-brand"
          >
            {copied === "link" ? <Check size={14} /> : <Copy size={14} />}
            {copied === "link" ? "Скопировано" : "Скопировать"}
          </button>
        </div>
        <p className="mt-2 text-xs text-ink-soft/70">
          Или с главной: «Вход для учеников» → код преподавателя.
        </p>
      </section>

    </main>
  );
}
