"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AtSign, Bell, MessageSquare, CalendarClock, CalendarX, Check, Clock, Palmtree, Sparkles, UserRoundPlus, X } from "lucide-react";
import { getNotifications, markNotificationsRead, type AppNotification, type NotificationType } from "@/lib/actions/notifications";
import { decideAbsence } from "@/lib/actions/absence";
import { useClickOutside } from "./TaskBits";
import { useTimeZone } from "./TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";

const ICON: Record<NotificationType, typeof Bell> = {
  assigned: UserRoundPlus,
  mention: AtSign,
  comment: MessageSquare,
  deadline: CalendarClock,
  ai_task: Sparkles,
  time_approval: Clock,
  absence_request: Palmtree,
  absence_decided: Palmtree,
  absence_cancelled: CalendarX,
};
const POLL_MS = 45_000;

/** Klocka med antal olästa. Hämtar nya notiser med jämna mellanrum. */
export function NotificationBell() {
  const tz = useTimeZone();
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
    if (n.type === "time_approval" || n.type.startsWith("absence_")) router.push("/tidrapportering");
    else if (n.note_id) router.push(`/anteckningar?anteckning=${n.note_id}`);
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
                        {formatInTz(n.created_at, tz, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </span>
                    {!n.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Oläst" />}
                  </button>
                  {n.type === "absence_request" && n.absence && (
                    <AbsenceDecision
                      absence={n.absence}
                      onDecided={(status) => {
                        setItems((list) => list.map((i) => (i.id === n.id ? { ...i, read: true, absence: { id: n.absence!.id, status } } : i)));
                        if (!n.read) setUnread((u) => Math.max(0, u - 1));
                        router.refresh();
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Admin: godkänn eller neka en ledighetsansökan direkt i notisen. */
function AbsenceDecision({ absence, onDecided }: { absence: NonNullable<AppNotification["absence"]>; onDecided: (status: "approved" | "rejected") => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (absence.status !== "pending") {
    return <p className="pb-2 pl-[2.1rem] text-xs text-muted">{absence.status === "approved" ? "Godkänd" : "Nekad"}</p>;
  }
  const decide = (approve: boolean) =>
    startTransition(async () => {
      const res = await decideAbsence(absence.id, approve);
      if (res.error) setError(res.error);
      else onDecided(approve ? "approved" : "rejected");
    });
  return (
    <div className="flex flex-wrap items-center gap-1.5 pb-2 pl-[2.1rem]">
      <button
        type="button"
        onClick={() => decide(true)}
        disabled={pending}
        className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-xs font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
      >
        <Check size={12} />
        Bevilja
      </button>
      <button
        type="button"
        onClick={() => decide(false)}
        disabled={pending}
        className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-xs text-ink-2 hover:bg-subtle disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink disabled:border-transparent"
      >
        <X size={12} />
        Neka
      </button>
      {error && <span role="alert" className="w-full text-xs text-alert">{error}</span>}
    </div>
  );
}
