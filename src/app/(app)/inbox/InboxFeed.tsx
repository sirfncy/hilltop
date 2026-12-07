"use client";

import { LinkSpinner } from "@/components/Spinner";
import { MailTaskDialog } from "./MailTaskDialog";
import { TodoList } from "./TodoList";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AtSign, Bell, CalendarClock, CalendarPlus, ListPlus, CalendarX, CalendarCheck, Clock, ExternalLink, Mail, MessageSquare, Trash2, Palmtree, Settings, Sparkles, UserRoundPlus, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Notice } from "@/components/Notice";
import { deleteNotifications, markNotificationsRead, type AppNotification, type NotificationType } from "@/lib/actions/notifications";
import { hideInboxItem, respondToInvite, saveInboxPrefs } from "@/lib/actions/inbox";
import type { InboxData, InboxItem, InviteResponse } from "@/lib/data/inbox";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, dateInTz, formatInTz } from "@/lib/timezone";
import { t, type Locale } from "@/lib/i18n";

const NOTI_ICON: Record<NotificationType, typeof Bell> = {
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
const NOTI_LABEL: Record<NotificationType, string> = {
  assigned: "Tilldelade ärenden",
  mention: "Nämnd med @",
  comment: "Nya kommentarer",
  deadline: "Deadline idag",
  ai_task: "Ärenden från Claude",
  time_approval: "Tid att godkänna",
  absence_request: "Ansökningar om ledighet",
  absence_decided: "Beslut om ledighet",
  absence_cancelled: "Borttagen ledighet",
};
const SOURCES = [
  { key: "notifications", label: "Notiser", hint: "Ärenden, @-nämningar och beslut" },
  { key: "invites", label: "Mötesinbjudningar", hint: "Från Google Kalender" },
  { key: "reminders", label: "Påminnelser", hint: "Till exempel att registrera tid" },
  { key: "mail", label: "Mejl", hint: "Olästa från Gmail" },
] as const;

const sourceOf = (i: InboxItem) => (i.kind === "notification" ? "notifications" : i.kind === "invite" ? "invites" : i.kind === "reminder" ? "reminders" : "mail");
const dayOf = (iso: string, tz: string) => dateInTz(iso, tz);
const clock = (iso: string, tz: string) => clockInTz(iso, tz);

/** Förklarar varför mejlen inte syns, i stället för att Inkorgen bara är tom. */
function MailProblemNotice({ problem, locale }: { problem: NonNullable<InboxData["mailProblem"]>; locale: Locale }) {
  return (
    <Notice tone="warning" className="mb-8" title={t(locale, "Mejlen kunde inte hämtas från Gmail")}>
      {problem === "api_disabled" && t(locale, "Gmail är inte påslaget i Hilltops Google Cloud-projekt. Den som sköter Google-uppsättningen behöver slå på Gmail API.")}
      {problem === "no_scope" && (
        <>
          {t(locale, "Hilltop har inte fått läsa din Gmail.")}{" "}
          <Link href="/installningar?flik=integrationer" className="text-primary hover:underline">
            {t(locale, "Koppla om Google")}
          </Link>
        </>
      )}
      {problem === "failed" && t(locale, "Gmail svarade inte. Försök igen om en stund.")}
    </Notice>
  );
}

function dayLabel(day: string, today: string) {
  const diff = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (diff === 0) return "Idag";
  if (diff === 1) return "Igår";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("sv-SE", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
}

function notificationHref(n: AppNotification) {
  if (n.type === "time_approval" || n.type.startsWith("absence_")) return "/tidrapportering";
  if (n.note_id) return `/anteckningar?anteckning=${n.note_id}`;
  if (n.task_id) return `/braden?${n.project_id ? `projekt=${n.project_id}&` : ""}arende=${n.task_id}`;
  return null;
}

/** Flödet med allt som är relevant för dig. Kugghjulet öppnar en sidopanel där man väljer vad som ska visas. */
export function InboxFeed({ data, locale }: { data: InboxData; locale: Locale }) {
  const tz = useTimeZone();
  const [off, setOff] = useState(new Set(data.off));
  const [panel, setPanel] = useState(false);
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ mail: Extract<InboxItem, { kind: "mail" }>; mode: "task" | "plan" } | null>(null);
  const [done, setDone] = useState<{ text: string; href: string } | null>(null);
  const [, startTransition] = useTransition();

  const toggle = (key: string) => {
    const next = new Set(off);
    if (!next.delete(key)) next.add(key);
    const prev = off;
    setOff(next);
    startTransition(async () => {
      const res = await saveInboxPrefs([...next]);
      if (res.error) {
        setError(res.error);
        setOff(prev);
      } else setError(null);
    });
  };

  const visible = useMemo(
    () => data.items.filter((i) => !cleared.has(i.id) && !off.has(sourceOf(i)) && !(i.kind === "notification" && off.has(`n:${i.n.type}`))),
    [data.items, off, cleared],
  );
  const groups = useMemo(() => {
    const map = new Map<string, InboxItem[]>();
    for (const i of visible) {
      const d = dayOf(i.at, tz);
      map.set(d, [...(map.get(d) ?? []), i]);
    }
    return [...map.entries()];
  }, [visible, tz]);

  const clearIds = (ids: string[], all?: boolean) => {
    const prev = cleared;
    setCleared(new Set([...cleared, ...ids]));
    startTransition(async () => {
      const res = all ? await deleteNotifications() : await deleteNotifications(ids[0]);
      if (res.error) {
        setError(res.error);
        setCleared(prev);
      } else setError(null);
    });
  };
  /** Döljer en sak (mejl, inbjudan, påminnelse) utan att läsa den. */
  const hide = (id: string) => {
    const prev = cleared;
    setCleared(new Set([...cleared, id]));
    startTransition(async () => {
      const res = await hideInboxItem(id);
      if (res.error) {
        setError(res.error);
        setCleared(prev);
      } else setError(null);
    });
  };
  const clearable = visible.filter((i) => i.kind === "notification");

  return (
    <div className="page">
      <PageHeader
        title="Inbox"
        actions={
          <div className="flex items-center gap-2">
          {clearable.length > 0 && (
            <button
              type="button"
              onClick={() => clearIds(clearable.map((i) => i.id), true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
            >
              <Trash2 size={14} />
              {t(locale, "Rensa alla notiser")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPanel(true)}
            aria-label="Välj vad som visas"
            title="Välj vad som visas"
            className="rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink"
          >
            <Settings size={16} />
          </button>
          </div>
        }
      />

      {done && (
        <Notice tone="success" className="mb-6" title={done.text}>
          <Link href={done.href} className="text-primary hover:underline">
            {done.href === "/veckoplan" ? t(locale, "Öppna veckoplanen") : t(locale, "Öppna brädet")}
          </Link>
        </Notice>
      )}
      <TodoList initial={data.todos} projects={data.projects} locale={locale} />
      {data.mailProblem && !off.has("mail") && <MailProblemNotice problem={data.mailProblem} locale={locale} />}

      {groups.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted">Inget nytt just nu.</p>
      ) : (
        <div className="space-y-8">
          {groups.map(([day, items]) => (
            <section key={day}>
              <h2 className="pb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{dayLabel(day, data.todayISO)}</h2>
              <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                {items.map((i) => (
                  <li key={i.id}>
                    <Row item={i} locale={locale} onClear={() => clearIds([i.id])} onHide={() => hide(i.id)} onMail={(mail, mode) => setDialog({ mail, mode })} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {dialog && (
        <MailTaskDialog
          key={`${dialog.mail.id}-${dialog.mode}`}
          mail={dialog.mail}
          mode={dialog.mode}
          data={data}
          todayISO={data.todayISO}
          locale={locale}
          onClose={() => setDialog(null)}
          onDone={(text, href) => {
            setCleared((c) => new Set([...c, dialog.mail.id]));
            setDone({ text, href });
          }}
        />
      )}
      {panel && <FilterPanel off={off} onToggle={toggle} error={error} onClose={() => setPanel(false)} />}
    </div>
  );
}

function Shell({ icon: Icon, unread, children, action }: { icon: typeof Bell; unread?: boolean; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 py-3.5">
      <Icon size={16} className={`mt-0.5 shrink-0 ${unread ? "text-primary" : "text-muted"}`} />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

function HideButton({ onClick, locale }: { onClick: () => void; locale: Locale }) {
  return (
    <button type="button" onClick={onClick} aria-label={t(locale, "Dölj")} title={t(locale, "Dölj utan att läsa")} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink">
      <X size={14} />
    </button>
  );
}

function Row({
  item,
  locale,
  onClear,
  onHide,
  onMail,
}: {
  item: InboxItem;
  locale: Locale;
  onClear: () => void;
  onHide: () => void;
  onMail: (mail: Extract<InboxItem, { kind: "mail" }>, mode: "task" | "plan") => void;
}) {
  const tz = useTimeZone();
  switch (item.kind) {
    case "notification":
      return <NotificationRow n={item.n} at={item.at} locale={locale} onClear={onClear} />;
    case "invite":
      return <InviteRow item={item} locale={locale} onHide={onHide} />;
    case "reminder":
      return (
        <Shell
          icon={Clock}
          unread
          action={
            <span className="flex shrink-0 items-center gap-1">
              <Link href={item.href} className="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle">
                <LinkSpinner size={12}>Registrera tid</LinkSpinner>
              </Link>
              <HideButton onClick={onHide} locale={locale} />
            </span>
          }
        >
          <p className="text-sm font-medium">{item.title}</p>
          <p className="text-xs text-ink-2">{item.body}</p>
        </Shell>
      );
    case "mail":
      return (
        <Shell
          icon={Mail}
          unread
          action={
            <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              <button type="button" onClick={() => onMail(item, "task")} className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-white hover:bg-primary-hover">
                <ListPlus size={12} /> {t(locale, "Skapa ärende")}
              </button>
              <button type="button" onClick={() => onMail(item, "plan")} className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle">
                <CalendarPlus size={12} /> {t(locale, "Lägg i veckoplan")}
              </button>
              <a href={item.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle">
                Öppna i Gmail <ExternalLink size={11} />
              </a>
              <HideButton onClick={onHide} locale={locale} />
            </span>
          }
        >
          <p className="truncate text-sm font-medium">{item.subject}</p>
          <p className="truncate text-xs text-ink-2">{item.snippet}</p>
          <p className="text-[11px] text-muted">{item.from} · {clock(item.at, tz)}</p>
        </Shell>
      );
  }
}

function NotificationRow({ n, at, locale, onClear }: { n: AppNotification; at: string; locale: Locale; onClear: () => void }) {
  const tz = useTimeZone();
  const [read, setRead] = useState(n.read);
  const router = useRouter();
  const href = notificationHref(n);
  const open = () => {
    if (!read) {
      setRead(true);
      markNotificationsRead(n.id);
    }
    if (href) router.push(href);
  };
  return (
    <Shell
      icon={NOTI_ICON[n.type]}
      unread={!read}
      action={
        <span className="flex shrink-0 items-center gap-1">
          {href && (
            <button type="button" onClick={open} className="rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle">
              Öppna ärendet
            </button>
          )}
          <button
            type="button"
            onClick={onClear}
            aria-label={t(locale, "Rensa")}
            title={t(locale, "Rensa")}
            className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={14} />
          </button>
        </span>
      }
    >
      <p className={`text-sm ${read ? "text-ink-2" : "font-medium"}`}>{n.title}</p>
      {n.body && <p className="truncate text-xs text-ink-2">{n.body}</p>}
      <p className="text-[11px] text-muted">{n.actor_name && `${n.actor_name} · `}{clock(at, tz)}</p>
    </Shell>
  );
}

const ANSWERS: Record<Exclude<InviteResponse, "needsAction">, string> = { accepted: "Du har tackat ja", tentative: "Du har svarat kanske", declined: "Du har tackat nej" };

function InviteRow({ item, locale, onHide }: { item: Extract<InboxItem, { kind: "invite" }>; locale: Locale; onHide: () => void }) {
  const tz = useTimeZone();
  const [response, setResponse] = useState<InviteResponse>(item.response);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const when = `${formatInTz(item.start, tz, { weekday: "short", day: "numeric", month: "short" })} ${clock(item.start, tz)}${item.end ? `–${clock(item.end, tz)}` : ""}`;
  const answer = (r: "accepted" | "tentative" | "declined") =>
    startTransition(async () => {
      const res = await respondToInvite(item.eventId, r);
      if (res.error) setError(res.error);
      else {
        setError(null);
        setResponse(r);
      }
    });
  const btn = "rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink disabled:border-transparent";
  return (
    <Shell icon={response === "needsAction" ? CalendarClock : CalendarCheck} unread={response === "needsAction"} action={<HideButton onClick={onHide} locale={locale} />}>
      <p className="text-sm font-medium">{item.title}</p>
      <p className="text-xs text-ink-2">{when}{item.organizer && ` · ${item.organizer}`}</p>
      {response === "needsAction" ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button type="button" disabled={pending} onClick={() => answer("accepted")} className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink">
            Tacka ja
          </button>
          <button type="button" disabled={pending} onClick={() => answer("tentative")} className={btn}>Kanske</button>
          <button type="button" disabled={pending} onClick={() => answer("declined")} className={btn}>Tacka nej</button>
          {item.link && (
            <a href={item.link} target="_blank" rel="noreferrer" className="ml-1 text-xs text-muted hover:text-ink">Visa i kalendern</a>
          )}
        </div>
      ) : (
        <p className="mt-1 text-xs text-muted">{ANSWERS[response]}</p>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
    </Shell>
  );
}

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onClick} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-line-strong"}`}>
      <span className={`absolute top-0.5 size-4 rounded-full bg-surface shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function FilterPanel({ off, onToggle, error, onClose: onCloseProp }: { off: Set<string>; onToggle: (key: string) => void; error: string | null; onClose: () => void }) {
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);

  return (
    <Slideover onClose={onClose} closing={closing} label="Välj vad som visas i Inbox" width={420}>
      <div className="flex flex-1 flex-col overflow-y-auto">
        <header className="flex items-center gap-2 border-b border-line px-6 py-3">
          <h2 className="font-display text-lg font-medium">Visa i Inbox</h2>
          <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
            <X size={18} />
          </button>
        </header>
        <ul className="divide-y divide-line border-y border-line">
          {SOURCES.map((s) => (
            <li key={s.key}>
              <div className="flex items-center gap-4 px-6 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{s.label}</span>
                  <span className="block text-xs text-muted">{s.hint}</span>
                </span>
                <Switch on={!off.has(s.key)} onClick={() => onToggle(s.key)} label={s.label} />
              </div>
              {s.key === "notifications" && !off.has("notifications") && (
                <ul className="pb-2">
                  {(Object.keys(NOTI_LABEL) as NotificationType[]).map((t) => (
                    <li key={t} className="flex items-center gap-4 py-1.5 pl-10 pr-6">
                      <span className="flex-1 text-sm text-ink-2">{NOTI_LABEL[t]}</span>
                      <Switch on={!off.has(`n:${t}`)} onClick={() => onToggle(`n:${t}`)} label={NOTI_LABEL[t]} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        {error && <Notice tone="error" className="mx-6">{error}</Notice>}
      </div>
    </Slideover>
  );
}
