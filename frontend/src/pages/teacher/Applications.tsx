// Заявки с витрины: «стать учеником» — принять (создать ученика с кодом
// входа и ссылкой) или отклонить.
import { useEffect, useState } from "react";
import { Check, Copy, Inbox, UserRoundPlus, X } from "lucide-react";
import { api } from "../../api";
import type { Application, Student } from "../../types";

export default function Applications() {
  const [list, setList] = useState<Application[] | null>(null);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Record<number, { student: Student; password?: string; mailed?: boolean }>>({});

  function load() {
    api
      .get<Application[]>("/api/applications")
      .then(setList)
      .catch((e) => setError(e.message));
  }

  useEffect(load, []);

  async function accept(app: Application) {
    try {
      const res = await api.post<{ student: Student; password?: string; mailed?: boolean }>(`/api/applications/${app.id}/accept`);
      setCreated((prev) => ({ ...prev, [app.id]: res }));
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "не получилось");
    }
  }

  async function decline(app: Application) {
    if (!window.confirm(`Отклонить заявку «${app.name}»?`)) return;
    try {
      await api.post(`/api/applications/${app.id}/decline`);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "не получилось");
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Заявки</h1>
        <p className="mt-1 text-ink-soft">
          Заявки «записаться на занятия» с вашей витрины (главной страницы сайта).
        </p>
      </header>

      {error && <p className="rounded-card bg-red-50 px-4 py-3 text-sm text-danger">{error}</p>}

      {list === null ? (
        <p className="text-ink-soft">Загружаем…</p>
      ) : list.length === 0 ? (
        <div className="rounded-card border border-dashed border-hairline bg-white p-10 text-center">
          <Inbox size={36} className="mx-auto text-ink-soft/50" />
          <p className="mt-3 font-semibold">Заявок пока нет</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
            Разошлите ссылку на вашу витрину — заявки с кнопки «Записаться на занятия» будут
            появляться здесь. Витрина настраивается в «Настройках».
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((app) => {
            const st = created[app.id];
            return (
              <div
                key={app.id}
                className={`rounded-card border bg-white p-5 ${
                  app.status === "new" ? "border-brand/40" : "border-hairline opacity-75"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold">{app.name}</p>
                    <p className="mt-0.5 break-words text-sm font-medium text-brand-strong">
                      {app.contact}
                    </p>
                    {app.note && (
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-soft">
                        {app.note}
                      </p>
                    )}
                    <p className="mt-2 text-xs text-ink-soft/60">
                      {new Date(app.createdAt).toLocaleString("ru-RU", {
                        day: "numeric",
                        month: "long",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  {app.status === "new" && !st && (
                    <div className="flex shrink-0 gap-2">
                      <button
                        onClick={() => accept(app)}
                        className="flex items-center gap-1.5 rounded-[10px] bg-brand px-3.5 py-2 text-sm font-bold text-white hover:bg-brand-strong"
                      >
                        <UserRoundPlus size={15} /> Принять
                      </button>
                      <button
                        onClick={() => decline(app)}
                        title="отклонить"
                        className="rounded-[10px] border border-hairline p-2 text-ink-soft hover:bg-red-50 hover:text-danger"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  )}
                  {app.status !== "new" && !st && (
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                        app.status === "accepted"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-hairline/60 text-ink-soft"
                      }`}
                    >
                      {app.status === "accepted" ? "принята" : "отклонена"}
                    </span>
                  )}
                </div>

                {st && (
                  <div className="mt-4 rounded-card border border-emerald-200 bg-emerald-50/60 p-4">
                    <p className="flex items-center gap-1.5 font-bold text-emerald-700">
                      <Check size={16} /> Ученик создан — отправьте ему доступ:
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {st.student.email && <CopyRow label="Логин (почта)" value={st.student.email} />}
                      {st.password && <CopyRow label="Пароль" value={st.password} />}
                      {!st.student.email && <CopyRow label="Код входа" value={st.student.entryCode} />}
                      <CopyRow label="Личная ссылка" value={`${window.location.origin}/s/${st.student.token}`} />
                    </div>
                    <p className="mt-2 text-xs text-emerald-800/80">
                      {st.password
                        ? st.mailed
                          ? "Письмо с логином и паролем уже ушло ученику. Войти можно с главной страницы → «Log in»."
                          : "Письмо не отправлено (почта не настроена) — передайте логин и пароль сами."
                        : "Код проще для мессенджера: ученик заходит с главной страницы → «Log in»."}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() =>
        navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        })
      }
      className="flex min-w-0 items-center justify-between gap-2 rounded-[10px] border border-emerald-200 bg-white px-3 py-2 text-left"
    >
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
          {label}
        </span>
        <span className="block truncate font-mono text-sm font-bold">{value}</span>
      </span>
      {copied ? (
        <Check size={15} className="shrink-0 text-emerald-600" />
      ) : (
        <Copy size={15} className="shrink-0 text-ink-soft" />
      )}
    </button>
  );
}
