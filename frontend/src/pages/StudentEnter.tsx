// Вход ученика по короткому коду (альтернатива личной ссылке).
import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound, Sparkles } from "lucide-react";
import { api } from "../api";

export default function StudentEnter() {
  const nav = useNavigate();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api.post<{ token: string }>("/api/public/enter", {
        code: code.trim().toUpperCase(),
      });
      nav(`/s/${res.token}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "код не найден");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-grid flex min-h-screen items-center justify-center bg-page px-4">
      <div className="w-full max-w-sm">
        <div className="rounded-card border border-hairline bg-white p-6 sm:p-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
            <KeyRound size={24} />
          </span>
          <h1 className="mt-4 text-2xl font-bold tracking-tight">Вход для учеников</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Введите код, который дал преподаватель.
          </p>
          <form onSubmit={submit} className="mt-5 space-y-3">
            <input
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Например: K7TM2P"
              maxLength={10}
              className="w-full rounded-[10px] border border-hairline px-3 py-3 text-center text-2xl font-bold tracking-[0.3em] focus:border-brand focus:outline-none"
            />
            <button
              disabled={busy || !code.trim()}
              className="w-full rounded-card bg-brand px-4 py-2.5 font-bold text-white hover:bg-brand-strong disabled:opacity-50"
            >
              {busy ? "Проверяем…" : "Войти"}
            </button>
            {error && <p className="text-center text-sm text-danger">{error}</p>}
          </form>
          <p className="mt-4 text-center text-xs text-ink-soft/70">
            Нет кода? Попросите его у преподавателя или перейдите по своей личной ссылке.
          </p>
        </div>
        <p className="mt-3 text-center text-xs text-ink-soft/70">
          <Link to="/login" className="font-semibold hover:text-ink">Вход для преподавателя</Link>
        </p>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-sm text-ink-soft">
          <Sparkles size={14} className="text-brand" />
          <Link to="/" className="font-semibold hover:text-ink">
            на главную
          </Link>
        </p>
      </div>
    </div>
  );
}
