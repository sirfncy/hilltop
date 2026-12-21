"use client";

import { LinkSpinner } from "@/components/Spinner";
import { MailTaskDialog } from "./MailTaskDialog";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { seenThisSession, setInboxUnread } from "@/lib/inboxUnreadStore";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, AtSign, Baby, Bell, Cake, CalendarOff, CalendarClock, CalendarPlus, ListPlus, CalendarX, CalendarCheck, Check, CheckCheck, Clock, ExternalLink, Mail, MessageSquare, Pencil, Trash2, Palmtree, SquareCheckBig, Video, X } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Notice } from "@/components/Notice";
import { deleteNotifications, markNotificationsRead, type AppNotification, type NotificationType } from "@/lib/actions/notifications";
import { autoTaskFromMail, hideInboxItem, markInboxSeen, respondToInvite } from "@/lib/actions/inbox";
import type { InboxData, InboxGoogle, InboxItem, InviteResponse } from "@/lib/data/inbox";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { clockInTz, dateInTz, formatInTz } from "@/lib/timezone";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import { Avatar, AvatarStack } from "@/components/AssigneeMenu";
import { Reactions } from "@/components/Reactions";
import { TaskChip } from "@/components/TaskChip";
import { DenyDialog, ReasonDialog } from "./AbsenceDialog";
import { useInboxGoogle } from "./InboxGoogle";
import { decideAbsence } from "@/lib/actions/absence";
import { ABSENCE_STYLE, type AbsenceKind } from "@/lib/absence";
import type { AwayCluster } from "@/lib/data/birthday";

const TONE = {
  task: "bg-leaf-100 text-leaf-900",
  info: "bg-primary-soft text-primary",
  orange: "bg-epic-orange-bg text-epic-orange-fg",
  yellow: "bg-epic-yellow-bg text-epic-yellow-fg",
  teal: "bg-epic-teal-bg text-epic-teal-fg",
  pink: "bg-epic-pink-bg text-epic-pink-fg",
  blue: "bg-epic-blue-bg text-epic-blue-fg",
  green: "bg-epic-green-bg text-epic-green-fg",
  gray: "bg-epic-gray-bg text-epic-gray-fg",
  red: "bg-epic-red-bg text-epic-red-fg",
  read: "bg-subtle text-muted",
};
const NOTI_ICON: Record<NotificationType, typeof Bell> = {
  assigned: SquareCheckBig,
  mention: AtSign,
  comment: MessageSquare,
  deadline: CalendarClock,
  task_updated: Pencil,
  time_approval: Clock,
  absence_request: Palmtree,
  absence_decided: Palmtree,
  absence_cancelled: CalendarX,
};
const NOTI_TONE: Record<NotificationType, string> = {
  assigned: TONE.task,
  mention: TONE.info,
  comment: TONE.info,
  deadline: TONE.orange,
  task_updated: TONE.info,
  time_approval: TONE.yellow,
  absence_request: TONE.blue,
  absence_decided: TONE.green,
  absence_cancelled: TONE.gray,
};
/** Knappar i raderna: samma storlek överallt */
/** Mejl som Claude håller på att göra till ärenden (knappen visar att det pågår) */
const DraftingCtx = createContext<Set<string>>(new Set());

const BTN = "inline-flex items-center gap-1.5 rounded-md border border-line px-3.5 py-2 text-sm text-ink-2 hover:bg-subtle disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled disabled:text-disabled-ink";
const BTN_PRIMARY = "inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink";
/** Ett kort tonar först bort, sedan fälls raden ihop så att kortet under glider upp. */
const EXIT_MS = 420;
const EXIT_TRANSITION =
  "opacity 220ms ease-out, grid-template-rows 320ms cubic-bezier(0.4,0,0.2,1) 100ms, margin 320ms cubic-bezier(0.4,0,0.2,1) 100ms";
const TITLE = "text-base font-medium text-ink";
// Ingressen under rubriken: luft ovanför och lite högre radavstånd
const BODY = "mt-1.5 text-sm leading-relaxed text-ink-2";
const LINK = "hover:underline focus-visible:underline";

/** Avsändare med avatar och tid. Får storlek av kortet (större i kolumnen, mindre under texten). */
function Meta({ name, avatar, time, size }: { name?: string | null; avatar?: string | null; time?: string; size: "sm" | "md" }) {
  return (
    <span className="inline-flex items-center gap-2">
      {/* Bara avataren – namnet syns vid hovring och läses upp av skärmläsare */}
      {name && (
        <span title={name} className="inline-flex">
          <Avatar name={name} src={avatar} size={size} />
          <span className="sr-only">{name}</span>
        </span>
      )}
      {time && <span>{time}</span>}
    </span>
  );
}
/** Namnen som kan taggas (@Namn) – markeras i kommentarerna, som i ärendet */
const MentionNames = createContext<string[]>([]);

/** Text där @Namn visas markerat, likadant som när man taggar någon i en kommentar */
function WithMentions({ text }: { text: string }) {
  const names = useContext(MentionNames);
  const parts = useMemo(() => {
    if (!names.length || !text.includes("@")) return null;
    const escaped = [...names].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return text.split(new RegExp(`(@(?:${escaped.join("|")}))`, "g"));
  }, [names, text]);
  if (!parts || parts.length < 2) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="mention-chip">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Första raderna av en längre text som ingress */
const snippet = (text: string | null | undefined, max = 180) => {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
};
const sourceOf = (i: InboxItem) =>
  i.kind === "notification" ? "notifications" : i.kind === "invite" || i.kind === "meet" ? "invites" : i.kind === "reminder" ? "reminders" : i.kind === "birthday" ? "birthdays" : i.kind === "away" ? "away" : "mail";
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
          <a href="/api/google/connect" className="text-primary hover:underline">
            {t(locale, "Koppla om Google")}
          </a>
        </>
      )}
      {problem === "failed" && t(locale, "Gmail svarade inte. Försök igen om en stund.")}
    </Notice>
  );
}

function dayLabel(day: string, today: string, locale: Locale) {
  const diff = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (diff === 0) return t(locale, "Idag");
  if (diff === 1) return t(locale, "Igår");
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(dateLocale(locale), { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
}

function notificationHref(n: AppNotification) {
  if (n.type === "time_approval" || n.type.startsWith("absence_")) return "/tidrapportering";
  if (n.note_id) return `/inbox?anteckning=${n.note_id}`; // öppnas i anteckningspanelen till höger
  // Ärenden utan projekt (t.ex. från veckoplanen) finns inte på något bräde – de syns i Mitt arbete
  if (n.task_id) return n.project_id ? `/kunder/${n.project_id}?arende=${n.task_id}` : "/mitt-arbete";
  return null;
}

/** Flödet med allt som är relevant för dig. Kugghjulet öppnar en sidopanel där man väljer vad som ska visas. */
export function InboxFeed({ data, locale, claude = false }: { data: InboxData; locale: Locale; claude?: boolean }) {
  const tz = useTimeZone();
  // Mejl och inbjudningar från Google kommer en stund efter resten och sorteras in när de är framme
  const fromGoogle = useInboxGoogle();
  const allItems = useMemo(
    () => (fromGoogle?.items.length ? [...data.items, ...fromGoogle.items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : data.items),
    [data.items, fromGoogle],
  );
  const mailProblem = data.mailProblem ?? fromGoogle?.mailProblem ?? null;
  const off = useMemo(() => new Set(data.off), [data.off]);
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ mail: Extract<InboxItem, { kind: "mail" }>; mode: "task" | "plan" } | null>(null);
  const [done, setDone] = useState<{ text: string; href: string; link?: string } | null>(null);
  // Mejl som Claude håller på att göra till ärenden
  const [drafting, setDrafting] = useState<Set<string>>(new Set());
  const openMail = (mail: Extract<InboxItem, { kind: "mail" }>, mode: "task" | "plan") => {
    if (mode === "plan" || !claude) return setDialog({ mail, mode });
    setDrafting((cur) => new Set([...cur, mail.id]));
    setError(null);
    void autoTaskFromMail(mail.id.replace(/^mail-/, ""))
      .then((res) => {
        if (res.manual) return setDialog({ mail, mode });
        if (res.error) return setError(t(locale, res.error));
        setCleared((c) => new Set([...c, mail.id]));
        setDone({
          text: t(locale, "Claude skapade {key} i {project}.", { key: res.key ?? t(locale, "ärendet"), project: res.projectName ?? "" }),
          href: `/kunder/${res.projectId}?arende=${res.taskId}`,
          link: t(locale, "Öppna ärendet"),
        });
      })
      .catch(() => setDialog({ mail, mode }))
      .finally(() => setDrafting((cur) => new Set([...cur].filter((id) => id !== mail.id))));
  };
  const [, startTransition] = useTransition();

  const visible = useMemo(
    () => allItems.filter((i) => !cleared.has(i.id) && !off.has(sourceOf(i)) && !(i.kind === "notification" && off.has(`n:${i.n.type}`))),
    [allItems, off, cleared],
  );
  // Notiser som blivit sedda här (hovrade eller öppnade) – för pricken vid Inbox i menyn
  // Övriga kort (påminnelser, mejl, inbjudningar …) som du sett sparas per användare
  const [seen, setSeen] = useState<Set<string>>(() => new Set([...data.seen, ...seenThisSession]));
  const markSeen = (item: InboxItem) => {
    if (seen.has(item.id)) return;
    seenThisSession.add(item.id);
    setSeen((cur) => new Set([...cur, item.id]));
    if (item.kind !== "notification") void markInboxSeen(item.id); // notiser sparas av NotificationRow
  };
  // Google-kort du redan sett lyser inte när de kommer
  const [googleSeen, setGoogleSeen] = useState<InboxGoogle | null>(null);
  if (fromGoogle && googleSeen !== fromGoogle) {
    setGoogleSeen(fromGoogle);
    if (fromGoogle.seen.length) setSeen((cur) => new Set([...cur, ...fromGoogle.seen]));
  }
  const isSeen = (i: InboxItem) => seen.has(i.id) || (i.kind === "notification" && i.n.read);
  // Samma regel som servern: allt i Inbox som du inte sett ännu
  const unread = visible.filter((i) => !isSeen(i)).length;
  useEffect(() => setInboxUnread(unread), [unread]);
  const groups = useMemo(() => {
    const map = new Map<string, InboxItem[]>();
    for (const i of visible) {
      const d = dayOf(i.at, tz);
      map.set(d, [...(map.get(d) ?? []), i]);
    }
    return [...map.entries()];
  }, [visible, tz]);

  /** Kort som håller på att försvinna: id -> fördröjning (ms). Raden animeras ut innan den tas bort på riktigt. */
  const [leaving, setLeaving] = useState<Map<string, number>>(new Map());
  const exit = (ids: string[], then: () => void) => {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return then();
    const step = ids.length > 1 ? 45 : 0;
    setLeaving((m) => new Map([...m, ...ids.map((id, n) => [id, n * step] as const)]));
    setTimeout(() => {
      then();
      setLeaving((m) => {
        const next = new Map(m);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }, EXIT_MS + (ids.length - 1) * step);
  };
  // Lägger till/tar bort id:n utifrån senaste läget, så att två snabba klick inte skriver över varandra
  const addCleared = (ids: string[]) => setCleared((cur) => new Set([...cur, ...ids]));
  const undoCleared = (ids: string[]) =>
    setCleared((cur) => {
      const next = new Set(cur);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  /** Rensar notiser. Kortens id är "n-<id i databasen>". */
  const clearIds = (ids: string[]) => {
    addCleared(ids);
    startTransition(async () => {
      const res = await deleteNotifications(ids.map((id) => id.replace(/^n-/, "")));
      if (res.error) {
        setError(res.error);
        undoCleared(ids);
      } else setError(null);
    });
  };
  /** Döljer en sak (mejl, inbjudan, påminnelse) utan att läsa den. */
  const hide = (id: string) => {
    addCleared([id]);
    startTransition(async () => {
      const res = await hideInboxItem(id);
      if (res.error) {
        setError(res.error);
        undoCleared([id]);
      } else setError(null);
    });
  };
  const clearable = visible.filter((i) => i.kind === "notification");

  const mentionNames = useMemo(() => data.people.map((p) => p.full_name ?? "").filter(Boolean), [data.people]);
  return (
    <MentionNames.Provider value={mentionNames}>
    <div className="page flex h-full min-h-full flex-col">
      <PageHeader
        title={t(locale, "Inbox")}
        actions={
          <div className="flex items-center gap-2">
          {clearable.length > 0 && (
            <button
              type="button"
              onClick={() => exit(clearable.map((i) => i.id), () => clearIds(clearable.map((i) => i.id)))}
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
            {done.link ?? (done.href === "/veckoplan" ? t(locale, "Öppna veckoplanen") : t(locale, "Öppna brädet"))}
          </Link>
        </Notice>
      )}
      {error && <Notice tone="error" className="mb-6">{error}</Notice>}
      {mailProblem && !off.has("mail") && <MailProblemNotice problem={mailProblem} locale={locale} />}

      {groups.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <CaughtUp locale={locale} />
        </div>
      ) : (
        <DraftingCtx.Provider value={drafting}>
          <div className="space-y-8">
            {groups.map(([day, items]) => (
              <section key={day}>
                <h2 className="mb-3 font-medium">{dayLabel(day, data.todayISO, locale)}</h2>
                <ul className="space-y-2">
                  {items.map((i) => (
                    <li
                      key={i.id}
                      style={{ transition: EXIT_TRANSITION, transitionDelay: `${leaving.get(i.id) ?? 0}ms` }}
                      className={`grid ${leaving.has(i.id) ? "pointer-events-none grid-rows-[0fr] opacity-0 !mb-0" : "grid-rows-[1fr]"}`}
                    >
                      <div className={leaving.has(i.id) ? "min-h-0 overflow-hidden" : "min-h-0"}>
                        <Row item={i} todayISO={data.todayISO} locale={locale} onClear={() => exit([i.id], () => clearIds([i.id]))} onHide={() => exit([i.id], () => hide(i.id))} onMail={openMail} onSeen={() => markSeen(i)} seen={isSeen(i)} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </DraftingCtx.Provider>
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
    </MentionNames.Provider>
  );
}

/** Inget kvar att göra: en lugn box med en ikon som svävar. */
function CaughtUp({ locale }: { locale: Locale }) {
  return (
    <div className="mx-auto mt-6 flex max-w-md flex-col items-center rounded-2xl border border-line px-8 py-12 text-center">
      <span className="relative mb-6 grid size-16 place-items-center">
        <span aria-hidden className="absolute inset-0 rounded-2xl bg-primary-200 motion-safe:animate-[ring-out_3.2s_ease-out_infinite]" />
        <span className="relative grid size-16 place-items-center rounded-2xl bg-surface text-primary shadow-sm ring-1 ring-line-strong motion-safe:animate-[float-soft_4s_ease-in-out_infinite]">
          <CheckCheck size={30} strokeWidth={1.8} />
        </span>
      </span>
      <h2 className="text-xl font-medium text-ink">{t(locale, "Du är helt ikapp")}</h2>
      <p className="mt-1.5 text-base text-ink-2">{t(locale, "Inget nytt just nu. Nya notiser, mejl och inbjudningar dyker upp här.")}</p>
      <Link
        href="/mitt-arbete"
        className="mt-6 inline-flex h-[38px] items-center gap-1.5 rounded-md border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-subtle"
      >
        {t(locale, "Gå till Mitt arbete")}
        <ArrowRight size={15} aria-hidden />
      </Link>
    </div>
  );
}

/** Sedd eller inte för ett kort i Inbox – ikonen tonas ner och pricken försvinner när kortet är sett. */
const SeenCtx = createContext<{ seen: boolean; onSeen: () => void } | null>(null);

function Shell({
  icon: Icon,
  tone,
  children,
  meta,
  below,
  action,
  dismiss,
  unread: unreadProp,
  onSeen: onSeenProp,
}: {
  icon: typeof Bell;
  /** Färg på ikonrutan */
  tone: string;
  children: React.ReactNode;
  /** Avsändare och tid: egen kolumn när kortet är brett, annars en liten rad under texten */
  meta?: (size: "sm" | "md") => React.ReactNode;
  /** Under namnet och tiden (t.ex. reaktioner) */
  below?: React.ReactNode;
  action?: React.ReactNode;
  /** Kryss uppe i kortets högra hörn */
  dismiss?: React.ReactNode;
  /** Röd prick uppe till vänster tills kortet är sett */
  unread?: boolean;
  /** Anropas när man hovrat en stund över kortet – det räknas som sett */
  onSeen?: () => void;
}) {
  // Kort som inte själva håller reda på läst/oläst får det från raden runt omkring
  const ctx = useContext(SeenCtx);
  const unread = unreadProp ?? (ctx ? !ctx.seen : false);
  const onSeen = onSeenProp ?? ctx?.onSeen;
  const toneClass = unreadProp === undefined && ctx?.seen ? TONE.read : tone;
  // En kort fördröjning, så att kort man bara drar musen förbi inte räknas som sedda
  const seenTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelSeen = () => {
    if (seenTimer.current) clearTimeout(seenTimer.current);
    seenTimer.current = null;
  };
  // Gäller både mus och tangentbord (fokus), så att även den som tabbar sig fram får korten lästa
  const startSeen = () => {
    if (!unread || !onSeen) return;
    cancelSeen();
    seenTimer.current = setTimeout(onSeen, 400);
  };
  useEffect(() => cancelSeen, []);
  return (
    <div className="@container flex items-center">
      <div
        onMouseEnter={startSeen}
        onMouseLeave={cancelSeen}
        onFocus={startSeen}
        onBlur={cancelSeen}
        className={`group/card relative flex min-w-0 flex-1 flex-col gap-3 rounded-xl border border-line bg-surface p-4 ${dismiss ? "pr-11 @md:pr-12" : ""} transition-[transform,box-shadow,border-color] duration-1000 ease-[cubic-bezier(0.25,1,0.5,1)] hover:border-line-strong hover:shadow-md motion-safe:hover:-translate-y-0.5 motion-safe:hover:scale-[1.01] @3xl:flex-row @3xl:items-center @md:gap-4 @md:p-5`}
      >
        {unread && <span aria-hidden className="absolute -left-1 -top-1 size-3 rounded-full bg-alert ring-2 ring-surface" />}
        <div className="flex min-w-0 flex-1 items-start gap-3 @md:gap-4 @3xl:items-center">
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl transition-transform duration-1000 @md:size-12 ease-[cubic-bezier(0.25,1,0.5,1)] motion-safe:group-hover/card:-rotate-3 motion-safe:group-hover/card:scale-105 ${toneClass}`}>
          <Icon size={22} strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          {children}
          {/* Smalt kort: avsändare, tid och reaktioner till vänster och knappen till höger, på en rad */}
          {(meta || below || action) && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line-strong pt-3 @3xl:hidden">
              {meta && <p className="text-xs text-muted">{meta("sm")}</p>}
              {below}
              {action && <div className="ml-auto min-w-0 [&>span]:flex-wrap [&>span]:justify-end">{action}</div>}
            </div>
          )}
        </div>
        </div>
        {(meta || below) && (
          <div className="hidden shrink-0 flex-col items-stretch gap-2 @3xl:flex">
            {meta && <p className="whitespace-nowrap text-right text-sm text-muted">{meta("md")}</p>}
            {below && <div className="flex justify-end border-t border-line-strong pt-2">{below}</div>}
          </div>
        )}
        {action && (
          <div className="hidden min-w-0 shrink-0 @3xl:block [&>span]:flex-wrap [&>span]:justify-end">{action}</div>
        )}
        {/* Sist i koden så att Tab tar kortets innehåll först och krysset sist (det syns ändå i hörnet) */}
        {dismiss && <div className="absolute right-2 top-2 z-10 @md:right-2.5 @md:top-2.5">{dismiss}</div>}
      </div>
    </div>
  );
}

/** Krysset i kortets hörn: diskret, syns tydligt när man hovrar kortet (alltid på pekskärm). */
const DISMISS =
  "grid size-7 place-items-center rounded-full text-muted transition-[opacity,background-color,color] hover:bg-subtle hover:text-ink focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100";

function HideButton({ onClick, locale }: { onClick: () => void; locale: Locale }) {
  return (
    <button type="button" onClick={onClick} aria-label={t(locale, "Dölj")} title={t(locale, "Dölj utan att läsa")} className={DISMISS}>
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
  onSeen,
  seen,
}: {
  item: InboxItem;
  todayISO: string;
  locale: Locale;
  onClear: () => void;
  onHide: () => void;
  onMail: (mail: Extract<InboxItem, { kind: "mail" }>, mode: "task" | "plan") => void;
  onSeen: () => void;
  seen: boolean;
}) {
  return (
    <SeenCtx.Provider value={{ seen, onSeen }}>
      <RowBody item={item} todayISO={todayISO} locale={locale} onClear={onClear} onHide={onHide} onMail={onMail} onSeen={onSeen} />
    </SeenCtx.Provider>
  );
}

function RowBody({
  item,
  todayISO,
  locale,
  onClear,
  onHide,
  onMail,
  onSeen,
}: {
  item: InboxItem;
  todayISO: string;
  locale: Locale;
  onClear: () => void;
  onHide: () => void;
  onMail: (mail: Extract<InboxItem, { kind: "mail" }>, mode: "task" | "plan") => void;
  onSeen: () => void;
}) {
  const tz = useTimeZone();
  const drafting = useContext(DraftingCtx).has(item.id);
  const dismiss = <HideButton onClick={onHide} locale={locale} />;
  switch (item.kind) {
    case "notification":
      return <NotificationRow n={item.n} at={item.at} locale={locale} onClear={onClear} onSeen={onSeen} />;
    case "invite":
      return <InviteRow item={item} locale={locale} onHide={onHide} />;
    case "meet":
      return (
        <Shell
          icon={Video}
          tone={TONE.teal}
          action={
            <a href={item.link} target="_blank" rel="noreferrer" onClick={onSeen} className={BTN_PRIMARY}>
              <Video size={13} />
              {t(locale, "Öppna Meet")}
            </a>
          }
          dismiss={dismiss}
        >
          <p className={TITLE}>
            <a href={item.link} target="_blank" rel="noreferrer" onClick={onSeen} className={LINK}>
              {item.title}
            </a>
          </p>
          <p className={BODY}>
            {t(locale, "Digitalt möte kl. {time}", { time: `${clock(item.start, tz)}–${clock(item.end, tz)}` })}
          </p>
        </Shell>
      );
    case "reminder":
      return (
        <Shell
          icon={Clock}
          tone={TONE.yellow}
          action={
            <Link href={item.href} className={BTN}>
              <LinkSpinner size={12}>{t(locale, "Registrera tid")}</LinkSpinner>
            </Link>
          }
          dismiss={dismiss}
        >
          <p className={TITLE}>
            <Link href={item.href} className={LINK}>{item.title}</Link>
          </p>
          <p className={BODY}>{item.body}</p>
        </Shell>
      );
    case "birthday":
      return (
        <Shell icon={Cake} tone={TONE.pink} meta={(size) => <Meta name={item.person.name} avatar={item.person.avatar} size={size} />} dismiss={dismiss}>
          <p className={TITLE}>{item.person.name} {t(locale, "fyller år idag")}</p>
          <p className={BODY}>{t(locale, "Dags att gratulera!")}</p>
        </Shell>
      );
    case "away":
      return <AwayRow cluster={item.cluster} todayISO={todayISO} locale={locale} onHide={onHide} />;
    case "mail":
      return (
        <Shell
          icon={Mail}
          tone={TONE.blue}
          meta={(size) => <Meta name={item.from} time={clock(item.at, tz)} size={size} />}
          action={
            <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              <button type="button" onClick={() => onMail(item, "task")} disabled={drafting} className={BTN}>
                {drafting ? <Loader2 size={13} className="animate-spin" /> : <ListPlus size={13} />}
                {drafting ? t(locale, "Claude skapar ärendet…") : t(locale, "Skapa ärende")}
              </button>
              <button type="button" onClick={() => onMail(item, "plan")} className={BTN}>
                <CalendarPlus size={13} /> {t(locale, "Lägg i veckoplan")}
              </button>
              <a
                href={item.link}
                target="_blank"
                rel="noreferrer"
                aria-label={t(locale, "Öppna i Gmail i ny flik")}
                title={t(locale, "Öppna i Gmail i ny flik")}
                className={`${BTN} !px-2.5`}
              >
                <span className="grid size-5 place-items-center">
                  <ExternalLink size={15} />
                </span>
              </a>
            </span>
          }
          dismiss={dismiss}
        >
          <p className={`line-clamp-2 break-words ${TITLE}`}>
            <a href={item.link} target="_blank" rel="noreferrer" className={LINK}>{item.subject}</a>
          </p>
          <p className={`line-clamp-2 ${BODY}`}>{item.snippet}</p>
        </Shell>
      );
  }
}

function NotificationRow({ n, at, locale, onClear, onSeen }: { n: AppNotification; at: string; locale: Locale; onClear: () => void; onSeen: () => void }) {
  const tz = useTimeZone();
  const [read, setRead] = useState(n.read || seenThisSession.has(`n-${n.id}`));
  const [reactions, setReactions] = useState(n.comment?.reactions ?? []);
  const [decision, setDecision] = useState<"approved" | "rejected" | null>(null);
  const [dialog, setDialog] = useState<"deny" | "reason" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deciding, startDeciding] = useTransition();
  const router = useRouter();
  const href = notificationHref(n);
  const open = () => {
    if (!read) {
      setRead(true);
      onSeen();
      markNotificationsRead(n.id);
    }
    if (href) router.push(href);
  };
  const taskTitle = n.task_title;
  const ingress = n.comment ? snippet(n.comment.body) : snippet(n.task_description) || (n.body && n.body !== taskTitle ? n.body : "");
  const markRead = () => {
    if (!read) {
      setRead(true);
      onSeen();
      markNotificationsRead(n.id);
    }
  };
  // Ledighet: admin beslutar direkt i notisen; den som ansökt kan läsa varför det blev nej
  const abs = n.absence;
  const pendingRequest = n.type === "absence_request" && abs?.status === "pending" && !decision;
  const decidedAs = n.type === "absence_request" && abs ? (decision ?? (abs.status === "pending" ? null : abs.status)) : null;
  const rejectedForMe = n.type === "absence_decided" && abs?.status === "rejected";
  const decide = (approve: boolean, reason?: string) =>
    new Promise<string | null>((resolve) =>
      startDeciding(async () => {
        const res = await decideAbsence(abs!.id, approve, reason);
        if (res.error) setError(res.error);
        else {
          setError(null);
          setDecision(approve ? "approved" : "rejected");
          markRead();
          onClear(); // beslutad – notisen försvinner
        }
        resolve(res.error ?? null);
      }),
    );
  // Beskedet "godkänd" behöver ingen knapp; nekad har "Se anledning"
  const showOpen = Boolean(href) && n.type !== "absence_decided";
  const tone = rejectedForMe && !read ? TONE.red : read ? TONE.read : NOTI_TONE[n.type];
  return (
    <>
    <Shell
      icon={rejectedForMe ? CalendarX : NOTI_ICON[n.type]}
      tone={tone}
      unread={!read}
      onSeen={markRead}
      meta={(size) => <Meta name={n.actor_name} avatar={n.actor_avatar} time={clock(at, tz)} size={size} />}
      below={n.comment ? <Reactions comment={{ id: n.comment.id, reactions }} onChange={setReactions} className="" /> : undefined}
      action={
        pendingRequest ? (
          <span className="flex shrink-0 items-center gap-2">
            <button type="button" disabled={deciding} onClick={() => decide(true)} className={BTN_PRIMARY}>
              <Check size={14} /> {t(locale, "Godkänn")}
            </button>
            <button type="button" disabled={deciding} onClick={() => setDialog("deny")} className={BTN}>
              <X size={14} /> {t(locale, "Neka")}
            </button>
          </span>
        ) : decidedAs ? (
          <span className="shrink-0 text-sm text-muted">{decidedAs === "approved" ? t(locale, "Godkänd") : t(locale, "Nekad")}</span>
        ) : rejectedForMe ? (
          <button
            type="button"
            onClick={() => {
              markRead();
              setDialog("reason");
            }}
            className={BTN}
          >
            {t(locale, "Se anledning")}
          </button>
        ) : (
          showOpen && (
            <span className="flex shrink-0 items-center gap-2">
              {showOpen && (
                <button type="button" onClick={open} className={BTN}>
                  {t(locale, n.task_id ? "Öppna ärendet" : n.note_id ? "Öppna anteckningen" : "Öppna tidrapportering")}
                </button>
              )}
            </span>
          )
        )
      }
      dismiss={
        <button
          type="button"
          onClick={onClear}
          aria-label={t(locale, "Rensa")}
          title={t(locale, "Rensa")}
          className={DISMISS}
        >
          <X size={14} />
        </button>
      }
    >
      {/* Rubriken och ärendet: luft mellan raderna när ärendet hamnar på en egen rad */}
      <p className={`${TITLE} ${taskTitle ? "flex flex-wrap items-center gap-x-1.5 gap-y-1.5" : ""}`}>
        {taskTitle ? (
          <>
            <span>{t(locale, n.title)}:</span>
            {href ? (
              <TaskChip title={taskTitle} taskKey={n.task_key} status={n.task_status} href={href} onClick={markRead} locale={locale} />
            ) : (
              <span className="font-medium text-ink">{taskTitle}</span>
            )}
          </>
        ) : (
          t(locale, n.title)
        )}
      </p>
      {ingress && (
        <p className={`line-clamp-2 ${BODY}`}>
          <WithMentions text={ingress} />
        </p>
      )}
      {error && <p role="alert" className="mt-1 text-sm text-alert">{error}</p>}
    </Shell>
    {dialog === "deny" && <DenyDialog subtitle={`${t(locale, n.title)} · ${n.body ?? ""}`} onSubmit={(reason) => decide(false, reason)} onClose={() => setDialog(null)} />}
    {dialog === "reason" && <ReasonDialog title={t(locale, n.title)} subtitle={n.body ?? ""} reason={abs?.decision_note ?? null} onClose={() => setDialog(null)} />}
    </>
  );
}

const AWAY_ICON: Record<"semester" | "ledighet" | "foraldraledighet", typeof Bell> = { semester: Palmtree, ledighet: CalendarOff, foraldraledighet: Baby };
const firstName = (n: string) => n.split(" ")[0];

/** "Anna", "Anna och Erik", "Anna, Erik och Sara" – eller "Anna, Erik och 3 till" när det är många. */
function nameList(names: string[], locale: Locale, max = 3) {
  const and = t(locale, "och");
  if (names.length <= max) return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;
  const rest = names.length - (max - 1);
  return `${names.slice(0, max - 1).join(", ")} ${and} ${t(locale, "{n} till", { n: rest })}`;
}

function awayTitle(kind: AbsenceKind, people: AwayCluster["people"], locale: Locale) {
  const many = people.length > 1;
  const verb =
    kind === "semester" ? t(locale, "är på semester") : kind === "foraldraledighet" ? t(locale, many ? "är föräldralediga" : "är föräldraledig") : t(locale, many ? "är lediga" : "är ledig");
  const who = people.length > 3 ? `${people.length} ${t(locale, "kollegor")}` : nameList(people.map((p) => firstName(p.name)), locale);
  return `${who} ${verb}`;
}

function dateSpan(start: string, end: string, locale: Locale) {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString(dateLocale(locale), { timeZone: "UTC", ...o });
  if (start === end) return f(start, { day: "numeric", month: "short" });
  if (start.slice(0, 7) === end.slice(0, 7)) return `${f(start, { day: "numeric" })}–${f(end, { day: "numeric", month: "short" })}`;
  return `${f(start, { day: "numeric", month: "short" })} – ${f(end, { day: "numeric", month: "short" })}`;
}

/** Kollegor som är lediga. Många samtidigt slås ihop till en rad; avatarerna visar namn och datum när man hovrar. */
function AwayRow({ cluster, todayISO, locale, onHide }: { cluster: AwayCluster; todayISO: string; locale: Locale; onHide: () => void }) {
  const { kind, people } = cluster;
  const ongoing = cluster.start <= todayISO;
  const when = ongoing ? `${t(locale, "Till och med")} ${dateSpan(cluster.end, cluster.end, locale)}` : dateSpan(cluster.start, cluster.end, locale);
  return (
    <Shell
      icon={AWAY_ICON[kind as keyof typeof AWAY_ICON] ?? CalendarOff}
      tone={ABSENCE_STYLE[kind]}
      action={
        <AvatarStack
          size="md"
          tooltip
          max={6}
          people={people.map((p) => ({ name: p.name, src: p.avatar, label: `${p.name} · ${dateSpan(p.start, p.end, locale)}` }))}
        />
      }
      dismiss={<HideButton onClick={onHide} locale={locale} />}
    >
      <p className={TITLE}>{awayTitle(kind, people, locale)}</p>
      <p className={BODY}>
        {when}
        {people.length > 3 && ` · ${nameList(people.map((p) => firstName(p.name)), locale, 3)}`}
      </p>
    </Shell>
  );
}

const ANSWERS: Record<Exclude<InviteResponse, "needsAction">, string> = { accepted: "Du har tackat ja", tentative: "Du har svarat kanske", declined: "Du har tackat nej" };

function InviteRow({ item, locale, onHide }: { item: Extract<InboxItem, { kind: "invite" }>; locale: Locale; onHide: () => void }) {
  const tz = useTimeZone();
  const [response, setResponse] = useState<InviteResponse>(item.response);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const when = `${formatInTz(item.start, tz, { weekday: "short", day: "numeric", month: "short" }, dateLocale(locale))} ${clock(item.start, tz)}${item.end ? `–${clock(item.end, tz)}` : ""}`;
  const answer = (r: "accepted" | "tentative" | "declined") =>
    startTransition(async () => {
      const res = await respondToInvite(item.eventId, r);
      if (res.error) setError(res.error);
      else {
        setError(null);
        setResponse(r);
      }
    });
  return (
    <Shell
      icon={response === "needsAction" ? CalendarClock : CalendarCheck}
      meta={item.organizer ? (size) => <Meta name={item.organizer} time={clock(item.at, tz)} size={size} /> : undefined}
      tone={response === "needsAction" ? TONE.teal : TONE.read}
      action={
        response === "needsAction" ? (
          <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            <button type="button" disabled={pending} onClick={() => answer("accepted")} className={BTN_PRIMARY}>
              {t(locale, "Tacka ja")}
            </button>
            <button type="button" disabled={pending} onClick={() => answer("tentative")} className={BTN}>{t(locale, "Kanske")}</button>
            <button type="button" disabled={pending} onClick={() => answer("declined")} className={BTN}>{t(locale, "Tacka nej")}</button>
            {item.link && (
              <a href={item.link} target="_blank" rel="noreferrer" className={BTN}>
                {t(locale, "Visa i kalendern")} <ExternalLink size={12} />
              </a>
            )}
          </span>
        ) : (
          <span className="shrink-0 text-sm text-muted">{t(locale, ANSWERS[response])}</span>
        )
      }
      dismiss={<HideButton onClick={onHide} locale={locale} />}
    >
      <p className={TITLE}>
        {item.link ? (
          <a href={item.link} target="_blank" rel="noreferrer" className={LINK}>{item.title}</a>
        ) : (
          item.title
        )}
      </p>
      <p className={BODY}>{when}</p>
      {error && <p role="alert" className="mt-1 text-xs text-alert">{error}</p>}
    </Shell>
  );
}
