"use client";

import { LinkSpinner } from "@/components/Spinner";
import { MailTaskDialog } from "./MailTaskDialog";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AtSign, Baby, Bell, Cake, CalendarOff, ChevronDown, CalendarClock, CalendarPlus, ListPlus, CalendarX, CalendarCheck, Clock, ExternalLink, Mail, MessageSquare, Trash2, Palmtree, Sparkles, UserRoundPlus, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Notice } from "@/components/Notice";
import { deleteNotifications, markNotificationsRead, type AppNotification, type NotificationType } from "@/lib/actions/notifications";
import { hideInboxItem, respondToInvite } from "@/lib/actions/inbox";
import type { InboxData, InboxItem, InviteResponse } from "@/lib/data/inbox";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, dateInTz, formatInTz } from "@/lib/timezone";
import { t, type Locale } from "@/lib/i18n";
import { AvatarStack } from "@/components/AssigneeMenu";
import { Reactions } from "@/components/Reactions";
import { ABSENCE_STYLE, type AbsenceKind } from "@/lib/absence";
import type { AwayCluster } from "@/lib/data/birthday";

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
const sourceOf = (i: InboxItem) =>
  i.kind === "notification" ? "notifications" : i.kind === "invite" ? "invites" : i.kind === "reminder" ? "reminders" : i.kind === "birthday" ? "birthdays" : i.kind === "away" ? "away" : "mail";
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
  const off = useMemo(() => new Set(data.off), [data.off]);
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ mail: Extract<InboxItem, { kind: "mail" }>; mode: "task" | "plan" } | null>(null);
  const [done, setDone] = useState<{ text: string; href: string } | null>(null);
  const [, startTransition] = useTransition();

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
      {error && <Notice tone="error" className="mb-6">{error}</Notice>}
      {data.mailProblem && !off.has("mail") && <MailProblemNotice problem={data.mailProblem} locale={locale} />}

      {groups.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted">Inget nytt just nu.</p>
      ) : (
        <div className="space-y-8">
          {groups.map(([day, items]) => (
            <section key={day}>
              <h2 className="mb-3 font-medium">{dayLabel(day, data.todayISO)}</h2>
              <ul className="space-y-2">
                {items.map((i) => (
                  <li key={i.id}>
                    <Row item={i} todayISO={data.todayISO} locale={locale} onClear={() => clearIds([i.id])} onHide={() => hide(i.id)} onMail={(mail, mode) => setDialog({ mail, mode })} />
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
    </div>
  );
}

function Shell({
  icon: Icon,
  big,
  unread,
  children,
  action,
  dismiss,
}: {
  icon?: typeof Bell;
  /** Stor ikon i en färgad ruta – för sådant som inte är en uppgift åt dig (födelsedagar, ledighet) */
  big?: { icon: typeof Bell; tone: string };
  unread?: boolean;
  children: React.ReactNode;
  action?: React.ReactNode;
  /** Kryss utanför kortet, vertikalt centrerat */
  dismiss?: React.ReactNode;
}) {
  const Big = big?.icon;
  return (
    <div className="flex items-center gap-1.5">
      <div className={`flex min-w-0 flex-1 items-start gap-3 rounded-xl border border-line bg-surface px-5 ${big ? "py-4" : "py-3.5"}`}>
      {Big ? (
        <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${big!.tone}`}>
          <Big size={22} strokeWidth={1.8} />
        </span>
      ) : (
        Icon && <Icon size={16} className={`mt-0.5 shrink-0 ${unread ? "text-primary" : "text-muted"}`} />
      )}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
      </div>
      {dismiss}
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
  todayISO,
  locale,
  onClear,
  onHide,
  onMail,
}: {
  item: InboxItem;
  todayISO: string;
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
            </span>
          }
          dismiss={<HideButton onClick={onHide} locale={locale} />}
        >
          <p className="text-sm font-medium">{item.title}</p>
          <p className="text-xs text-ink-2">{item.body}</p>
        </Shell>
      );
    case "birthday":
      return (
        <Shell
          big={{ icon: Cake, tone: "bg-primary-soft text-primary" }}
          dismiss={<HideButton onClick={onHide} locale={locale} />}
        >
          <p className="text-sm font-medium">{item.person.name} {t(locale, "fyller år idag")}</p>
          <p className="text-xs text-ink-2">{t(locale, "Dags att gratulera!")}</p>
        </Shell>
      );
    case "away":
      return <AwayRow cluster={item.cluster} todayISO={todayISO} locale={locale} onHide={onHide} />;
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
            </span>
          }
          dismiss={<HideButton onClick={onHide} locale={locale} />}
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
  const [reactions, setReactions] = useState(n.comment?.reactions ?? []);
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
        </span>
      }
      dismiss={
        <button
          type="button"
          onClick={onClear}
          aria-label={t(locale, "Rensa")}
          title={t(locale, "Rensa")}
          className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink"
        >
          <X size={14} />
        </button>
      }
    >
      <p className={`text-sm ${read ? "text-ink-2" : "font-medium"}`}>{n.title}</p>
      {n.body && <p className="truncate text-xs text-ink-2">{n.body}</p>}
      <p className="text-[11px] text-muted">{n.actor_name && `${n.actor_name} · `}{clock(at, tz)}</p>
      {n.comment && <Reactions comment={{ id: n.comment.id, reactions }} onChange={setReactions} />}
    </Shell>
  );
}

const AWAY_ICON: Record<"semester" | "ledighet" | "foraldraledighet", typeof Bell> = { semester: Palmtree, ledighet: CalendarOff, foraldraledighet: Baby };
const firstName = (n: string) => n.split(" ")[0];

/** "Anna", "Anna och Erik", "Anna, Erik och Sara" – eller "Anna, Erik och 3 till" när det är många. */
function nameList(names: string[], locale: Locale, max = 3) {
  const and = locale === "en" ? "and" : "och";
  if (names.length <= max) return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
  const rest = names.length - (max - 1);
  return `${names.slice(0, max - 1).join(", ")} ${and} ${rest} ${locale === "en" ? "more" : "till"}`;
}

function awayTitle(kind: AbsenceKind, people: AwayCluster["people"], locale: Locale) {
  const many = people.length > 1;
  const verb =
    kind === "semester" ? t(locale, "är på semester") : kind === "foraldraledighet" ? t(locale, many ? "är föräldralediga" : "är föräldraledig") : t(locale, many ? "är lediga" : "är ledig");
  const who = people.length > 3 ? `${people.length} ${t(locale, "kollegor")}` : nameList(people.map((p) => firstName(p.name)), locale);
  return `${who} ${verb}`;
}

function dateSpan(start: string, end: string, locale: Locale) {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : "sv-SE", { timeZone: "UTC", ...o });
  if (start === end) return f(start, { day: "numeric", month: "short" });
  if (start.slice(0, 7) === end.slice(0, 7)) return `${f(start, { day: "numeric" })}–${f(end, { day: "numeric", month: "short" })}`;
  return `${f(start, { day: "numeric", month: "short" })} – ${f(end, { day: "numeric", month: "short" })}`;
}

/** Kollegor som är lediga. Många samtidigt slås ihop till en rad (med avatarer och en lista man kan veckla ut). */
function AwayRow({ cluster, todayISO, locale, onHide }: { cluster: AwayCluster; todayISO: string; locale: Locale; onHide: () => void }) {
  const [open, setOpen] = useState(false);
  const { kind, people } = cluster;
  const ongoing = cluster.start <= todayISO;
  const when = ongoing ? `${t(locale, "Till och med")} ${dateSpan(cluster.end, cluster.end, locale)}` : dateSpan(cluster.start, cluster.end, locale);
  const many = people.length > 1;
  return (
    <Shell
      big={{ icon: AWAY_ICON[kind as keyof typeof AWAY_ICON] ?? CalendarOff, tone: ABSENCE_STYLE[kind] }}
      action={
        <span className="flex shrink-0 items-center gap-1">
          {many && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-subtle"
            >
              {t(locale, open ? "Dölj lista" : "Visa vilka")}
              <ChevronDown size={12} className={open ? "rotate-180" : ""} />
            </button>
          )}
        </span>
      }
      dismiss={<HideButton onClick={onHide} locale={locale} />}
    >
      <p className="text-sm font-medium">{awayTitle(kind, people, locale)}</p>
      <p className="text-xs text-ink-2">
        {when}
        {many && people.length > 3 && ` · ${nameList(people.map((p) => firstName(p.name)), locale, 3)}`}
      </p>
      {many && !open && (
        <span className="mt-1.5 block">
          <AvatarStack size="md" people={people.slice(0, 6).map((p) => ({ name: p.name, src: p.avatar }))} />
        </span>
      )}
      {open && (
        <ul className="mt-2 space-y-1 text-xs">
          {people.map((p) => (
            <li key={p.id} className="flex items-baseline gap-2">
              <span className="font-medium text-ink-2">{p.name}</span>
              <span className="text-muted">{dateSpan(p.start, p.end, locale)}</span>
            </li>
          ))}
        </ul>
      )}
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
    <Shell icon={response === "needsAction" ? CalendarClock : CalendarCheck} unread={response === "needsAction"} dismiss={<HideButton onClick={onHide} locale={locale} />}>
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
