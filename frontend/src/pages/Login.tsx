// Вход в кабинет учителя (один аккаунт).
import { FormEvent, useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, api } from "../api";
import type { Me } from "../types";

export default function Login() {
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [linkError, setLinkError] = useState("");

  // вход по ссылке из письма: она подтверждает владение почтой и пускает сразу
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("el");
    if (!token) return;
    let alive = true;
    api
      .post<{ token: string }>("/api/auth/email-login", { token })
      .then((res) => {
        if (!alive) return;
        if (res?.token) nav(`/s/${res.token}`);
        else setLinkError("ссылка не сработала — войдите по паролю");
      })
      .catch((e) => {
        if (alive) setLinkError(e instanceof Error ? e.message : "ссылка недействительна или устарела");
      });
    return () => {
      alive = false;
    };
  }, [nav]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api.post<Me & { role?: string; token?: string }>("/api/auth/login", { email, password });
      if (res?.role === "student" && res.token) {
        nav(`/s/${res.token}`);
        return;
      }
      nav("/t");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не получилось, попробуйте ещё раз");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-grid flex min-h-screen items-center justify-center bg-page px-4">
      <div className="w-full max-w-sm rounded-card border border-hairline bg-white p-8 shadow-sm">
        <div className="mb-6 text-center">
          <GraduationCap className="mx-auto text-brand" size={36} />
          <h1 className="mt-2 text-xl font-semibold">Вход в кабинет</h1>
          <p className="mt-1 text-sm text-ink-soft">для преподавателя</p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-soft">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-hairline px-3 py-2 focus:border-hairline/400 focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium text-ink-soft">Пароль</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-hairline px-3 py-2 focus:border-hairline/400 focus:outline-none"
            />
          </label>

          {(error || linkError) && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error || linkError}</p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-card bg-brand px-4 py-2.5 font-medium text-white hover:bg-brand-strong disabled:opacity-50"
          >
            {busy ? "Проверяем…" : "Войти"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm">
          <Link to="/" className="text-ink-soft hover:text-ink-soft">
            ← на главную
          </Link>
        </p>
      </div>
    </div>
  );
}
