// Общая шапка кабинета ученика: навигация «Занятия / Сообщения / Настройки»
// с бейджем непрочитанных ответов преподавателя (обновляется мгновенно, SSE).
import { useEffect, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { BookOpen, MessageCircle, Settings } from "lucide-react";
import { api } from "../../api";
import { subscribeStudent } from "../../events";

export default function StudentNav() {
  const { token } = useParams();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    const load = () =>
      api
        .get<{ count: number }>(`/api/s/${token}/messages/unread`)
        .then((d) => setUnread(d.count))
        .catch(() => {});
    load();
    const onCounters = () => load();
    window.addEventListener("valschool:counters", onCounters);
    const unsub = subscribeStudent(token!, () => load());
    return () => {
      window.removeEventListener("valschool:counters", onCounters);
      unsub();
    };
  }, [token]);

  const items = [
    { to: `/s/${token}`, label: "Занятия", Icon: BookOpen, end: true },
    { to: `/s/${token}/messages`, label: "Сообщения", Icon: MessageCircle, end: false },
    { to: `/s/${token}/settings`, label: "Настройки", Icon: Settings, end: false },
  ];

  return (
    <nav className="flex gap-1 border-b border-hairline bg-white px-2">
      {items.map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            `-mb-px flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-2 text-sm font-semibold transition-colors ${
              isActive
                ? "border-brand text-brand-strong"
                : "border-transparent text-ink-soft hover:text-ink"
            }`
          }
        >
          <Icon size={15} className="shrink-0" />
          <span className="truncate">{label}</span>
          {label === "Сообщения" && unread > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-xs font-bold text-white">
              {unread}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
