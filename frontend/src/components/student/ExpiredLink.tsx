import { GraduationCap } from "lucide-react";

export default function ExpiredLink({ text }: { text?: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f5f6f8] px-4">
      <div className="w-full max-w-md rounded-card border border-hairline bg-white p-6 text-center">
        <GraduationCap className="mx-auto mb-3 text-brand" size={34} />
        <h1 className="text-xl font-bold">Ссылка устарела</h1>
        <p className="mt-2 text-sm text-ink-soft">
          {text || "Похоже, эта ссылка больше не действует (например, её обновил преподаватель)."} Войдите по email и
          паролю — мы откроем ваш личный кабинет.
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
