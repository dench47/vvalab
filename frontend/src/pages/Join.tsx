// Приглашение в класс: шаг 1 — почта, шаг 2 — 4-значный код
// из письма. После кода аккаунт создаётся и сразу привязывается к классу.
import { FormEvent, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { GraduationCap, KeyRound, Mail } from "lucide-react";
import { api, ApiError } from "../api";

type InviteInfo = { teacherName: string; className: string };

export default function Join() {
  const { code } = useParams();
  const nav = useNavigate();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [notFound, setNotFound] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [digit, setDigit] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!code) return;
    api
      .get<InviteInfo>(`/api/public/invite/${code}`)
      .then(setInfo)
      .catch((e) => setNotFound(e instanceof ApiError ? e.message : "приглашение не найдено"));
  }, [code]);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNote("");
    setBusy(true);
    try {
      await api.post("/api/public/join/start", { code, email });
      setStep("code");
      setNote(`Код отправлен на ${email}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "не удалось отправить код");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await api.post<{ token: string }>("/api/public/join/verify", {
        code,
        email,
        digit: digit.trim(),
      });
      nav(`/s/${res.token}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "не удалось войти");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-grid flex min-h-screen items-center justify-center bg-page px-4 py-10">
      <div className="w-full max-w-md rounded-card border border-hairline bg-white p-7 shadow-sm">
        <div className="mb-5 text-center">
          <GraduationCap className="mx-auto text-brand" size={34} />
          <h1 className="mt-2 text-xl font-bold">Приглашение на занятия</h1>
          {info ? (
            <p className="mt-1 text-sm text-ink-soft">
              {info.teacherName || "Преподаватель"}
              {info.className ? ` · класс «${info.className}»` : ""}
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink-soft">{notFound || "Проверяем ссылку…"}</p>
          )}
        </div>

        {info && step === "email" && (
          <form onSubmit={sendCode} className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink-soft">Почта</span>
              <div className="flex items-center gap-2 rounded-lg border border-hairline px-3">
                <Mail size={16} className="text-ink-soft" />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full bg-transparent py-2.5 focus:outline-none"
                />
              </div>
            </label>
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
            <button
              disabled={busy || !email.includes("@")}
              className="w-full rounded-card bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
            >
              {busy ? "Отправляем…" : "Продолжить"}
            </button>
            <p className="text-center text-xs text-ink-soft">
              На эту почту придёт 4-значный код для входа.
            </p>
          </form>
        )}

        {info && step === "code" && (
          <form onSubmit={verify} className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-ink-soft">
                Код из письма
              </span>
              <div className="flex items-center gap-2 rounded-lg border border-hairline px-3">
                <KeyRound size={16} className="text-ink-soft" />
                <input
                  autoFocus
                  required
                  inputMode="numeric"
                  maxLength={4}
                  value={digit}
                  onChange={(e) => setDigit(e.target.value.replace(/\D/g, ""))}
                  placeholder="0000"
                  className="w-full bg-transparent py-2.5 text-center text-2xl font-bold tracking-[0.4em] focus:outline-none"
                />
              </div>
            </label>
            {note && <p className="text-sm text-emerald-700">{note}</p>}
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
            <button
              disabled={busy || digit.length < 4}
              className="w-full rounded-card bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-strong disabled:opacity-50"
            >
              {busy ? "Проверяем…" : "Войти в аккаунт"}
            </button>
            <button
              type="button"
              onClick={() => { setStep("email"); setDigit(""); setError(""); setNote(""); }}
              className="w-full text-center text-xs text-ink-soft underline"
            >
              Другая почта
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-xs text-ink-soft">
          Уже есть аккаунт? <a href="/?login=1" className="text-brand-strong underline">Войти</a>
        </p>
      </div>
    </div>
  );
}
