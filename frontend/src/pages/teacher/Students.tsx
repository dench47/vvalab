// Ученики: учитель создаёт ученика вручную (почта+имя →
// логин и пароль, письмо уходит автоматически) или приглашает по общей ссылке,
// по которой ученик регистрируется сам (почта → 4-значный код из письма).
import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Copy, KeyRound, Link2, Mail, Pause, Trash2, UserPlus, X } from "lucide-react";
import { api } from "../../api";
import type { Student } from "../../types";

type Created = { email: string; password: string; mailed: boolean };

export default function Students() {
  const nav = useNavigate();
  const [students, setStudents] = useState<Student[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  const [invite, setInvite] = useState<{ url: string } | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteNote, setInviteNote] = useState("");
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<Student[]>("/api/students").then(setStudents).catch((e) => setError(e.message));
  }, []);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1500);
    } catch {
      window.prompt("Скопируйте вручную:", text);
    }
  }

  async function removeStudent(st: Student) {
    if (!window.confirm(`Удалить ученика «${st.name}» и весь его прогресс? Это нельзя отменить.`)) return;
    try {
      await api.del(`/api/students/${st.id}`);
      setStudents((prev) => (prev ? prev.filter((x) => x.id !== st.id) : prev));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "не удалось удалить ученика");
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setError("");
    setBusy(true);
    try {
      const res = await api.post<{ student: Student; password?: string; mailed?: boolean }>("/api/students", {
        name: n,
        email: email.trim(),
        note: "",
      });
      setStudents((prev) => [...(prev ?? []), res.student]);
      if (res.password) setCreated({ email: res.student.email, password: res.password, mailed: !!res.mailed });
      setName("");
      setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "не получилось");
    } finally {
      setBusy(false);
    }
  }

  async function openInvite() {
    setInviteOpen(true);
    setError("");
    setInviteNote("");
    if (invite) return;
    try {
      const res = await api.get<{ url: string }>("/api/invite");
      setInvite({ url: res.url });
    } catch (err) {
      setError(err instanceof Error ? err.message : "не удалось получить ссылку");
    }
  }

  async function sendInvite() {
    setError("");
    setInviteNote("");
    try {
      const res = await api.post<{ sent: boolean; url?: string }>("/api/invite/email", { email: inviteEmail });
      if (res.sent) setInviteNote("Письмо отправлено");
      else setInviteNote("Почта не настроена — скопируйте ссылку и отправьте сами");
    } catch (err) {
      setError(err instanceof Error ? err.message : "не удалось отправить письмо");
    }
  }

  if (students === null) {
    return <p className="text-ink-soft">{error || "Загружаем…"}</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Ученики</h1>
          <p className="text-sm text-ink-soft">Всего: {students.length}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={openInvite}
            className="inline-flex items-center gap-1.5 rounded-[12px] border border-hairline bg-white px-4 py-2.5 font-semibold hover:border-brand"
          >
            <Link2 size={16} /> Пригласить по ссылке
          </button>
          <button
            onClick={() => { setCreateOpen(true); setCreated(null); setError(""); }}
            className="inline-flex items-center gap-1.5 rounded-[12px] bg-brand px-4 py-2.5 font-bold text-white hover:bg-brand-strong"
          >
            <UserPlus size={16} /> Создать ученика
          </button>
        </div>
      </div>

      {error && <p className="rounded-[12px] bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {students.length === 0 ? (
        <p className="rounded-card border border-dashed border-hairline bg-white p-10 text-center text-ink-soft">
          Пока нет учеников. Создайте первого — он получит логин и пароль, либо отправьте ему ссылку-приглашение.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {students.map((st) => (
            <StudentCard key={st.id} student={st} onOpen={() => nav(`/t/students/${st.id}`)} onDelete={() => void removeStudent(st)} />
          ))}
        </div>
      )}

      {inviteOpen && (
        <Modal title="Пригласить по ссылке" onClose={() => { setInviteOpen(false); setError(""); }}>
          <p className="text-sm text-ink-soft">
            Отправьте ссылку ученику: он укажет свою почту, получит 4-значный код письмом и сам создаст аккаунт.
          </p>
          {invite ? (
            <>
              <div className="mt-3 flex items-center gap-2">
                <input readOnly value={invite.url} className="min-w-0 flex-1 rounded-lg border border-hairline bg-page px-2 py-2 text-xs" />
                <button
                  onClick={() => copy(invite.url, "invite")}
                  className="shrink-0 rounded-lg border border-hairline px-3 py-2 text-xs font-semibold"
                >
                  {copied === "invite" ? "Скопировано" : "Копировать"}
                </button>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="почта ученика (необязательно)"
                  className="min-w-0 flex-1 rounded-lg border border-hairline px-2 py-2 text-xs"
                />
                <button
                  onClick={sendInvite}
                  disabled={!inviteEmail.includes("@")}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Mail size={13} /> Отправить
                </button>
              </div>
              {inviteNote && <p className="mt-2 text-xs text-emerald-700">{inviteNote}</p>}
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-soft">Загружаем ссылку…</p>
          )}
        </Modal>
      )}

      {createOpen && (
        <Modal title="Создать ученика" onClose={() => { setCreateOpen(false); setCreated(null); setError(""); }}>
          {created ? (
            <div className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="font-semibold">
                Данные для входа{created.mailed ? " — письмо отправлено ученику" : ""}:
              </p>
              <p className="mt-1">Логин: <b>{created.email}</b></p>
              <p>Пароль: <b>{created.password}</b></p>
              <button
                onClick={() => copy(`${created.email} / ${created.password}`, "cred")}
                className="mt-2 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold"
              >
                {copied === "cred" ? "Скопировано" : "Скопировать"}
              </button>
            </div>
          ) : (
            <form onSubmit={add} className="space-y-2">
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <p className="text-sm text-ink-soft">
                Ученик войдёт по почте и паролю — пароль сгенерируем и покажем, письмо уйдёт автоматически.
              </p>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Имя ученика"
                className="w-full rounded-lg border border-hairline px-3 py-2.5"
              />
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Почта (логин)"
                className="w-full rounded-lg border border-hairline px-3 py-2.5"
              />
              <button
                disabled={busy || !name.trim() || !email.includes("@")}
                className="w-full rounded-[12px] bg-brand px-4 py-2.5 font-bold text-white disabled:opacity-50"
              >
                {busy ? "Создаём…" : "Создать ученика"}
              </button>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-card bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold">{title}</h3>
          <button onClick={onClose} className="rounded p-1 text-ink-soft hover:bg-page"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// StudentCard — карточка ученика: вся площадь открывает карточку,
// код/ссылка/пароль копируются кнопками внутри.
function StudentCard({ student, onOpen, onDelete }: { student: Student; onOpen: () => void; onDelete: () => void }) {
  const [copied, setCopied] = useState("");
  const letter = (student.name.trim()[0] ?? "?").toUpperCase();
  const origin = window.location.origin;
  const link = `${origin}/s/${student.token}`;

  async function copy(what: "link" | "code") {
    const text = what === "link" ? link : student.entryCode;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      window.prompt("Скопируйте вручную:", text);
    }
  }

  return (
    <div
      onClick={onOpen}
      className="group cursor-pointer rounded-[16px] border border-hairline bg-white p-4 transition hover:border-brand/60 hover:shadow-sm"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 select-none items-center justify-center rounded-full bg-brand-soft text-lg font-extrabold text-brand-strong">
          {letter}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{student.name}</p>
          <p className="truncate text-sm text-ink-soft">{student.email || "почта не указана"}</p>
        </div>
        {student.active ? (
          <span title="доступ открыт">
            <Check size={17} className="shrink-0 text-brand-strong" />
          </span>
        ) : (
          <span title="доступ заморожен">
            <Pause size={17} className="shrink-0 text-ink-soft" />
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline/70 pt-3">
        {student.entryCode && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              copy("code");
            }}
            title="короткий код входа (старый способ)"
            className="rounded-[10px] bg-page px-2.5 py-1.5 font-mono text-sm font-bold tracking-wider text-ink hover:bg-brand-soft/60"
          >
            {copied === "code" ? "скопировано ✓" : student.entryCode}
          </button>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            copy("link");
          }}
          className="flex items-center gap-1.5 rounded-[10px] border border-hairline px-2.5 py-1.5 text-sm font-semibold text-ink-soft hover:border-brand hover:text-ink"
        >
          {copied === "link" ? <Check size={14} /> : <Copy size={14} />}
          {copied === "link" ? "Скопировано" : "Личная ссылка"}
        </button>
        <button
          onClick={async (e) => {
            e.stopPropagation();
            if (!student.email) {
              window.alert("Сначала укажите почту ученика в его карточке");
              return;
            }
            try {
              const res = await api.post<{ email: string; password: string }>(`/api/students/${student.id}/password`);
              window.alert(`Данные для входа:\nЛогин: ${res.email}\nПароль: ${res.password}`);
            } catch (err) {
              window.alert(err instanceof Error ? err.message : "не удалось сбросить пароль");
            }
          }}
          title="новый пароль и вход по почте"
          className="flex items-center gap-1.5 rounded-[10px] border border-hairline px-2.5 py-1.5 text-sm font-semibold text-ink-soft hover:border-brand hover:text-ink"
        >
          <KeyRound size={14} /> Пароль
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(); }}
          title="Удалить ученика"
          className="ml-auto flex items-center gap-1.5 rounded-[10px] border border-red-200 px-2.5 py-1.5 text-sm font-semibold text-red-500 hover:bg-red-50"
        >
          <Trash2 size={14} /> Удалить
        </button>
      </div>
    </div>
  );
}
