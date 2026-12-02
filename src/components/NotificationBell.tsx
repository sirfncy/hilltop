"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AtSign, Bell, CalendarClock, Clock, Sparkles, UserRoundPlus } from "lucide-react";
import { getNotifications, markNotificationsRead, type AppNotification, type NotificationType } from "@/lib/actions/notifications";
import { useClickOutside } from "./TaskBits";

const ICON: Record<NotificationType, typeof Bell> = {
  assigned: UserRoundPlus,
  mention: AtSign,
  deadline: CalendarClock,
  ai_task: Sparkles,
  time_approval: Clock,
};
const POLL_MS = 45_000;

/** Klocka med antal olästa. Hämtar nya notiser med jämna mellanrum. */
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(root, open, close);

  useEffect(() => {
    let alive = true;
    const load = () =>
      getNotifications().then((res) => {
        if (!alive) return;
        setItems(res.items);
        setUnread(res.unread);
      });
    load();
    const timer = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  function openItem(n: AppNotification) {
    setOpen(false);
    if (!n.read) {
      setItems((list) => list.map((i) => (i.id === n.id ? { ...i, read: true } : i)));
      setUnread((u) => Math.max(0, u - 1));
      markNotificationsRead(n.id);
    }
    if (n.type === "time_approval") router.push("/tidrapportering");
    else if (n.task_id) router.push(`/braden?${n.project_id ? `projekt=${n.project_id}&` : ""}arende=${n.task_id}`);
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={unread ? `Notiser, ${unread} olästa` : "Notiser"}
        className="relative rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink"
      >
        <Bell size={16} strokeWidth={1.8} />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-medium leading-4 text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1 w-80 rounded-lg border border-line bg-surface shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-sm font-medium">Notiser</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => {
                  setItems((list) => list.map((i) => ({ ...i, read: true })));
                  setUnread(0);
                  markNotificationsRead();
                }}
                className="text-xs text-muted hover:text-ink"
              >
                Markera alla som lästa
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto p-1">
            {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Inga notiser än.</li>}
            {items.map((n) => {
              const Icon = ICON[n.type];
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => openItem(n)}
                    className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-subtle"
                  >
                    <Icon size={15} className={`mt-0.5 shrink-0 ${n.read ? "text-muted" : "text-primary"}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm ${n.read ? "text-ink-2" : "font-medium"}`}>{n.title}</span>
                      {n.body && <span className="block truncate text-xs text-ink-2">{n.body}</span>}
                      <span className="block text-[11px] text-muted">
                        {n.actor_name && `${n.actor_name} · `}
                        {new Date(n.created_at).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </span>
                    {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Oläst" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
