import { safeFetch } from "@/lib/safeFetch";
import { cache } from "react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient, getAuth } from "@/lib/supabase/server";
import { getNotifications, type AppNotification } from "@/lib/actions/notifications";
import { getReminderStatus } from "@/lib/actions/settings";
import { getUserSettingsRow } from "@/lib/settings";
import { ensureDeadlineNotifications } from "@/lib/deadlines";
import { getGoogleAccessToken, googleConfigured } from "@/lib/google";
import { getProjects } from "@/lib/data/projects";
import { getPeople } from "@/lib/data/people";
import { getDemoPersona } from "@/lib/dev/demoPersona";
import type { Person, Reaction } from "@/lib/types";
import { isWorkday } from "@/lib/holidays";
import { getBirthdaysOn, getTeamAway, type AwayCluster, type Birthday } from "@/lib/data/birthday";
import { clockInTz, dayRangeUtc, shiftISODate, todayInTz, zonedToUtc } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";

type Tr = Awaited<ReturnType<typeof getT>>;

/** Det som en kund får se i Inbox: sådant som rör deras egna ärenden. Inget om kollegors ledighet, tid, mejl eller möten. */
const CUSTOMER_NOTIFICATIONS: AppNotification["type"][] = ["assigned", "mention", "comment", "deadline"];

export type InviteResponse = "needsAction" | "accepted" | "tentative" | "declined";

export type InboxItem =
  | { kind: "notification"; id: string; at: string; n: AppNotification }
  | { kind: "invite"; id: string; at: string; eventId: string; title: string; start: string; end: string | null; organizer: string | null; link: string | null; response: InviteResponse }
  | { kind: "reminder"; id: string; at: string; title: string; body: string; href: string }
  | { kind: "birthday"; id: string; at: string; person: Birthday }
  | { kind: "away"; id: string; at: string; cluster: AwayCluster }
  | { kind: "mail"; id: string; at: string; from: string; subject: string; snippet: string; link: string }
  /** Digitalt möte som börjar inom 10 minuter – syns från 10 min före start tills mötet är slut */
  | { kind: "meet"; id: string; at: string; title: string; start: string; end: string; link: string };

/** Ett Meet-kort ska bara synas från 10 minuter före start tills mötet är slut. Övriga kort alltid. */
export const isDue = (i: InboxItem, now = Date.now()) => i.kind !== "meet" || (Date.parse(i.at) <= now && Date.parse(i.end) > now);

/** Varför mejlen inte kunde hämtas: Gmail avstängt i Google Cloud, saknad behörighet eller annat fel */
export type MailProblem = "api_disabled" | "no_scope" | "failed";
export type InboxData = {
  items: InboxItem[];
  todayISO: string;
  google: boolean;
  off: string[];
  /** Kort (utom notiser, som har eget lästläge) som du redan sett – id:n bland items */
  seen: string[];
  mailProblem?: MailProblem | null;
  projects: { id: string; name: string; code: string | null }[];
  people: Person[];
  me: string | null;
};
/** position = platsen i listan (lägst först); en flyttad uppgift får ett värde mellan sina grannar */
export type InboxTodo = { id: string; title: string; done: boolean; position: number };

const fmtHours = (h: number) => `${Math.round(h * 100) / 100}`.replace(".", ",");

/** Det som är bortvalt i Inbox: "notifications", "invites", "reminders", "mail" eller "n:<notistyp>". */
export async function getOff(): Promise<string[]> {
  if (!isSupabaseConfigured) return [];
  const off = ((await getUserSettingsRow())?.inbox_prefs as { off?: string[] } | null)?.off;
  return Array.isArray(off) ? off : [];
}

export async function getTodos(): Promise<InboxTodo[]> {
  if (!isSupabaseConfigured)
    return ["Boka lunch med Anna", "Skicka offert till Kund AB", "Läsa igenom workshopanteckningar"].map((title, i) => ({
      id: `00000000-0000-0000-0000-00000000000${i + 1}`,
      title,
      done: false,
      position: i + 1,
    }));
  const [supabase, tz] = await Promise.all([createClient(), getTimeZone()]);
  // Klara snabbuppgifter rensas vid midnatt: allt som bockades av före dagens början (din tidszon) tas bort.
  // Tiden de gav ligger kvar som förslag i tidrapporten. Listan hoppar själv över dem, så den väntar inte på rensningen.
  const startOfToday = dayRangeUtc(todayInTz(tz), tz).from;
  const [{ data }] = await Promise.all([
    supabase
      .from("inbox_todos")
      .select("id, title, done, position")
      .or(`done.is.false,done_at.is.null,done_at.gte."${startOfToday}"`)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase.from("inbox_todos").delete().eq("done", true).lt("done_at", startOfToday),
  ]);
  return (data ?? []).map((t) => ({ ...t, position: Number(t.position) })) as InboxTodo[];
}

/** Sådant du dolt respektive sett i Inbox (id:n). */
async function getHiddenAndSeen(): Promise<{ hidden: string[]; seen: string[] }> {
  if (!isSupabaseConfigured) return { hidden: [], seen: [] };
  const row = await getUserSettingsRow();
  const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
  return { hidden: list(row?.inbox_hidden), seen: list(row?.inbox_seen) };
}

async function reminders(now: Date, todayISO: string, tz: string, tr: Tr): Promise<InboxItem[]> {
  const out: InboxItem[] = [];
  const today = await getReminderStatus(todayISO);
  if (!today.enabled) return out;
  const nowHHMM = clockInTz(now, tz);

  if (isWorkday(todayISO) && nowHHMM >= today.time && today.logged < today.required) {
    out.push({
      kind: "reminder",
      id: `time-${todayISO}`,
      at: zonedToUtc(todayISO, today.time, tz),
      title: tr("Dags att registrera tid"),
      body: tr("Du har registrerat {logged} av {required} timmar idag.", { logged: fmtHours(today.logged), required: fmtHours(today.required) }),
      href: "/tidrapportering",
    });
  }
  return out;
}

type GEvent = {
  id: string;
  summary?: string;
  status?: string;
  htmlLink?: string;
  hangoutLink?: string;
  created?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: InviteResponse }[];
  organizer?: { displayName?: string; email?: string; self?: boolean };
};

const MEET_LEAD_MS = 10 * 60_000;

async function invites(token: string, now: Date, tr: Tr): Promise<InboxItem[]> {
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });
  const res = await safeFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const { items = [] } = (await res.json()) as { items?: GEvent[] };
  // Digitala möten som snart börjar (eller pågår). Tas med en stund i förväg, eftersom svaret sparas i minnet
  // en kort stund – isDue avgör när kortet faktiskt syns.
  const soon = items
    .filter(
      (e) =>
        e.status !== "cancelled" &&
        e.hangoutLink &&
        e.start?.dateTime &&
        e.end?.dateTime &&
        Date.parse(e.start.dateTime) - now.getTime() <= MEET_LEAD_MS + GOOGLE_CACHE_MS &&
        !e.attendees?.some((a) => a.self && a.responseStatus === "declined"),
    )
    .map((e): InboxItem => ({
      kind: "meet",
      id: `meet-${e.id}-${e.start!.dateTime}`,
      at: new Date(Date.parse(e.start!.dateTime!) - MEET_LEAD_MS).toISOString(),
      title: e.summary || tr("(Ingen titel)"),
      start: e.start!.dateTime!,
      end: e.end!.dateTime!,
      link: e.hangoutLink!,
    }));
  const pending = items
    .filter((e) => e.status !== "cancelled" && e.start?.dateTime && e.attendees?.some((a) => a.self && a.responseStatus === "needsAction"))
    .map((e): InboxItem => ({
      kind: "invite",
      id: `invite-${e.id}`,
      at: e.created ?? e.start!.dateTime!,
      eventId: e.id,
      title: e.summary || tr("(Ingen titel)"),
      start: e.start!.dateTime!,
      end: e.end?.dateTime ?? null,
      organizer: e.organizer?.displayName ?? e.organizer?.email ?? null,
      link: e.htmlLink ?? null,
      response: "needsAction",
    }));
  return [...soon, ...pending];
}

/**
 * Kalendermejl (inbjudningar, ändringar, avbokningar och svar) behöver inte synas som mejl i Inbox:
 * inbjudan kommer redan som kalenderförfrågan, och svaren syns i kalendern. De flesta sorteras bort
 * redan i Gmail-sökningen (de har en .ics-fil); rubrikerna fångar resten.
 */
const CALENDAR_MAIL =
  /^(invitation|updated invitation|updated event|canceled event|cancelled event|event canceled|event cancelled|accepted|declined|tentatively accepted|inbjudan|uppdaterad inbjudan|uppdaterad händelse|inställd händelse|händelsen har ställts in|accepterad|accepterat|godkänd|godkänt|har accepterat|avböjd|avböjt|preliminärt accepterad)\b[^:]*:/i;

async function mail(token: string, tr: Tr): Promise<{ items: InboxItem[]; problem: MailProblem | null }> {
  const base = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
  const headers = { Authorization: `Bearer ${token}` };
  const list = await safeFetch(`${base}?${new URLSearchParams({ q: "is:unread newer_than:7d -filename:ics", labelIds: "INBOX", maxResults: "15" })}`, { headers, cache: "no-store" });
  if (!list.ok) {
    // 403 kan betyda att Gmail API är avstängt i Google Cloud eller att kopplingen saknar mejlbehörighet
    const body = (await list.json().catch(() => null)) as { error?: { details?: { reason?: string }[]; status?: string } } | null;
    const disabled = body?.error?.details?.some((d) => d.reason === "SERVICE_DISABLED");
    return { items: [], problem: disabled ? "api_disabled" : list.status === 403 ? "no_scope" : "failed" };
  }
  const { messages = [] } = (await list.json()) as { messages?: { id: string }[] };
  const meta = new URLSearchParams([["format", "metadata"], ["metadataHeaders", "From"], ["metadataHeaders", "Subject"]]);
  const full = await Promise.all(
    messages.map(async (m) => {
      const r = await safeFetch(`${base}/${encodeURIComponent(m.id)}?${meta}`, { headers, cache: "no-store" });
      return r.ok ? ((await r.json()) as { id: string; snippet?: string; internalDate?: string; payload?: { headers?: { name: string; value: string }[] } }) : null;
    }),
  );
  const items = full
    .filter((m): m is NonNullable<typeof m> => m !== null)
    .filter((m) => !CALENDAR_MAIL.test(m.payload?.headers?.find((x) => x.name.toLowerCase() === "subject")?.value ?? ""))
    .map((m): InboxItem => {
    const h = (name: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === name)?.value ?? "";
    const from = h("from");
    return {
      kind: "mail",
      id: `mail-${m.id}`,
      at: new Date(Number(m.internalDate ?? Date.now())).toISOString(),
      from: from.replace(/\s*<.*>$/, "").replace(/^"|"$/g, "") || from,
      subject: h("subject") || tr("(Inget ämne)"),
      snippet: (m.snippet ?? "").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
      link: `https://mail.google.com/mail/u/0/#inbox/${m.id}`,
    };
  });
  return { items, problem: null };
}

/** Födelsedagar idag – en rad per person, med id som ändras varje år så att "dölj" inte gäller för alltid. */
async function birthdays(todayISO: string, tz: string): Promise<InboxItem[]> {
  const people = await getBirthdaysOn(todayISO);
  return people.map((person): InboxItem => ({ kind: "birthday", id: `birthday-${person.id}-${todayISO.slice(0, 4)}`, at: zonedToUtc(todayISO, "00:00", tz), person }));
}

/** Kollegor som är lediga de närmaste två veckorna, klustrade per sort av ledighet. */
async function away(todayISO: string, tz: string): Promise<InboxItem[]> {
  const clusters = await getTeamAway(todayISO, shiftISODate(todayISO, 14));
  return clusters.map((cluster): InboxItem => ({
    kind: "away",
    id: `away-${cluster.kind}-${cluster.start}-${cluster.end}-${cluster.people.length}`,
    // Pågående ledighet hör till idag, kommande till den dag den börjar
    at: zonedToUtc(cluster.start > todayISO ? cluster.start : todayISO, "00:01", tz),
    cluster,
  }));
}

function demo(now: Date, todayISO: string, tr: Tr, meName: string): InboxData {
  const day = (n: number) => shiftISODate(todayISO, n);
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  const inHours = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const n = (id: string, type: AppNotification["type"], title: string, body: string, h: number, read = false, actor = "Anna Lind", extra: Partial<AppNotification> = {}): InboxItem => ({
    kind: "notification",
    id: `n-${id}`,
    at: ago(h),
    n: { id, type, title, body, task_id: null, project_id: null, actor_name: actor || null, created_at: ago(h), read, absence: null, ...extra },
  });
  const task = (id: string, title: string, description: string, status: NonNullable<AppNotification["task_status"]> = "in_progress") => ({
    task_id: id,
    project_id: "webb",
    task_title: title,
    task_description: description,
    task_key: `WEB-${id.replace(/\D/g, "")}`,
    task_status: status,
  });
  const r = (emoji: string, count: number, mine = false, names: string[] = []) => ({ emoji, count, mine, names });
  return {
    todayISO,
    google: true,
    off: [],
    seen: [],
    projects: [{ id: "webb", name: "Kund AB", code: "WEB" }],
    // Namnen som kan taggas – så att @Namn markeras i kommentarerna
    people: [meName, "Anna Lind", "Sara Nord", "Omar Khan", "Maja Ek"].map((name, i) => ({ id: `demo-p${i}`, full_name: name, email: null })),
    me: null,
    items: [
      n("1", "assigned", "Nytt ärende till dig", "Uppdatera startsidan efter workshopen", 1, false, "Anna Lind", task("t42", "Uppdatera startsidan efter workshopen", "Efter workshopen i förra veckan vill vi lyfta fram de tre viktigaste flödena överst och korta ner hjälptexterna. Se anteckningarna i Figma för förslag på ordning.")),
      n("2", "mention", "Du nämndes i en kommentar", "Kontraster", 5, true, "Anna Lind", { ...task("t37", "Kontraster i menyn", ""), comment: { id: "c2", body: `@${meName} kan du titta på kontrasterna i sidomenyn? Några av grå texterna når inte AA.`, reactions: [r("👍", 1, false, ["Anna Lind"])] } }),
      n("3", "comment", "Ny kommentar", "Checkout-flödet", 0.5, false, "Sara Nord", { ...task("t51", "Checkout-flödet", ""), comment: { id: "c3", body: "Jag har lagt in nya texter på bekräftelsesidan, ser det bra ut? Jag har också bytt knappen till ”Slutför köp”.", reactions: [r("❤️", 2, true, ["Du", "Omar Khan"]), r("🎉", 1, false, ["Maja Ek"])] } }),
      n("4", "comment", "Ny kommentar", "Onboarding", 2.5, false, "Omar Khan", { ...task("t52", "Onboarding för nya kunder", ""), comment: { id: "c4", body: "Klart från min sida, kan någon granska innan vi skickar till kunden?", reactions: [] } }),
      n("5", "deadline", "Deadline idag", "Fixa kontrast i menyn", 4, false, "", task("t31", "Fixa kontrast i menyn", "Höj kontrasten på inaktiva menyval och hjälptexter så att de uppfyller AA.")),
      n("7", "time_approval", "Tid väntar på godkännande", "Du har 3 tidsförslag som väntar på dig", 7, false, ""),
      n("8", "absence_request", "Maja Ek ansöker om ledighet", "21–24 dec.", 8, false, "Maja Ek", { absence: { id: "demo-abs-1", status: "pending" } }),
      n("9", "absence_decided", "Din semester är godkänd", "28 dec – 3 jan", 9, true, "Erik Berg", { absence: { id: "demo-abs-2", status: "approved" } }),
      n("10", "absence_decided", "Din ledighet är nekad", "15–16 dec.", 10, false, "Erik Berg", { absence: { id: "demo-abs-3", status: "rejected", decision_note: "Två andra i teamet är redan lediga de dagarna och vi har kundleverans den 16:e. Hör av dig om du vill flytta ledigheten till veckan efter." } }),
      { kind: "invite", id: "invite-1", at: ago(2), eventId: "demo", title: "Designgenomgång", start: inHours(26), end: inHours(27), organizer: "Anna Lind", link: null, response: "needsAction" },
      { kind: "birthday", id: "birthday-demo", at: ago(0.1), person: { id: "demo-b", name: "Erik Berg", avatar: null } },
      {
        kind: "away",
        id: "away-demo-1",
        at: ago(0.3),
        cluster: {
          kind: "semester",
          start: day(0),
          end: day(9),
          people: [
            { id: "a", name: "Anna Lind", avatar: null, start: day(0), end: day(4) },
            { id: "b", name: "Sara Nord", avatar: null, start: day(1), end: day(9) },
            { id: "c", name: "Omar Khan", avatar: null, start: day(2), end: day(6) },
            { id: "d", name: "Maja Ek", avatar: null, start: day(3), end: day(5) },
          ],
        },
      },
      { kind: "away", id: "away-demo-2", at: inHours(30), cluster: { kind: "foraldraledighet", start: day(1), end: day(60), people: [{ id: "e", name: "Maja Ek", avatar: null, start: day(1), end: day(60) }] } },
      { kind: "reminder", id: "time-demo", at: ago(0.2), title: tr("Dags att registrera tid"), body: tr("Du har registrerat {logged} av {required} timmar idag.", { logged: 4, required: 8 }), href: "/tidrapportering" },
      { kind: "mail", id: "mail-1", at: ago(3), from: "Erik Berg", subject: "Underlag inför kundmötet", snippet: "Hej! Här kommer underlaget vi pratade om, hör av dig om något saknas.", link: "https://mail.google.com" },
    ],
  };
}

/** Allt som är relevant för dig: notiser, mötesinbjudningar, påminnelser och mejl – nyast först. */
export const getInbox = cache(getInboxUncached);
/** Lägger på ärendets titel och beskrivning på notiser som gäller ett ärende. */
async function withTasks(items: AppNotification[]): Promise<AppNotification[]> {
  const ids = [...new Set(items.map((n) => n.task_id).filter((x): x is string => Boolean(x)))];
  if (!ids.length) return items;
  const supabase = await createClient();
  const { data } = await supabase.from("tasks").select("id, title, description, status, number, jira_issue_key, projects(code)").in("id", ids);
  type Row = { id: string; title: string; description: string | null; status: NonNullable<AppNotification["task_status"]>; number: number | null; jira_issue_key: string | null; projects: { code: string | null } | { code: string | null }[] | null };
  const byId = new Map(((data ?? []) as unknown as Row[]).map((t) => [t.id, t]));
  return items.map((n) => {
    const t = n.task_id ? byId.get(n.task_id) : null;
    if (!t) return n;
    const code = Array.isArray(t.projects) ? t.projects[0]?.code : t.projects?.code;
    const key = t.jira_issue_key ?? (code && t.number ? `${code}-${t.number}` : null);
    return { ...n, task_title: t.title, task_description: t.description, task_key: key, task_status: t.status };
  });
}

/** Kopplar kommentarsnotiser till själva kommentaren (den senaste i ärendet före notisen) så att man kan reagera direkt i Inbox. */
async function withComments(items: AppNotification[], me: string | null): Promise<AppNotification[]> {
  const wanted = items.filter((n) => n.task_id && (n.type === "comment" || (n.type === "mention" && n.title.includes("kommentar"))));
  if (!wanted.length || !me) return items;
  const supabase = await createClient();
  const { data } = await supabase
    .from("task_comments")
    .select("id, task_id, body, author_id, created_at, comment_reactions(user_id, emoji, profiles(full_name))")
    .in("task_id", [...new Set(wanted.map((n) => n.task_id as string))])
    .neq("author_id", me)
    .order("created_at", { ascending: false })
    .limit(200);
  type Row = { id: string; task_id: string; body: string; created_at: string; comment_reactions: { user_id: string; emoji: string; profiles: { full_name: string | null } | null }[] | null };
  const rows = (data ?? []) as unknown as Row[];
  return items.map((n) => {
    if (!wanted.includes(n)) return n;
    const limit = Date.parse(n.created_at) + 5_000;
    const c = rows.find((r) => r.task_id === n.task_id && Date.parse(r.created_at) <= limit);
    if (!c) return n;
    const by = new Map<string, Reaction>();
    for (const r of c.comment_reactions ?? []) {
      const e = by.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false, names: [] };
      e.count += 1;
      e.mine ||= r.user_id === me;
      if (r.profiles?.full_name) e.names.push(r.profiles.full_name);
      by.set(r.emoji, e);
    }
    return { ...n, comment: { id: c.id, body: c.body, reactions: [...by.values()] } };
  });
}

async function getInboxUncached(): Promise<InboxData> {
  const now = new Date();
  const tz = await getTimeZone();
  const todayISO = todayInTz(tz);
  const tr = await getT();
  if (!isSupabaseConfigured) return demo(now, todayISO, tr, (await getDemoPersona()).full_name ?? "Admin Andersson");

  // Bara det som finns i vår egen databas – mejl och inbjudningar från Google fylls på efteråt (getInboxGoogle),
  // så att Inbox inte behöver vänta på Google innan något syns
  const customer = (await getCurrentProfile().catch(() => null))?.user_type === "kund";
  const [notis, rem, off, marks, projects, people, auth, bdays, awayItems] = await Promise.all([
    notificationsOnce().catch(() => ({ items: [] as AppNotification[] })),
    customer ? [] : reminders(now, todayISO, tz, tr).catch(() => []),
    offOnce(),
    hiddenAndSeenOnce(),
    getProjects().catch(() => []),
    getPeople().catch(() => []),
    getAuth(),
    customer ? [] : birthdays(todayISO, tz).catch(() => []),
    customer ? [] : away(todayISO, tz).catch(() => []),
  ]);
  const hide = new Set(marks.hidden);
  const myNotis = customer ? notis.items.filter((n) => CUSTOMER_NOTIFICATIONS.includes(n.type)) : notis.items;
  // Ärendeuppgifter och kommentarer hämtas samtidigt och läggs ihop
  const [withTask, withComment] = await Promise.all([
    withTasks(myNotis).catch(() => myNotis),
    withComments(myNotis, auth.user?.id ?? null).catch(() => myNotis),
  ]);
  const enriched = withTask.map((n, i) => (withComment[i]?.comment ? { ...n, comment: withComment[i].comment } : n));
  const items: InboxItem[] = [
    ...enriched.map((n): InboxItem => ({ kind: "notification", id: `n-${n.id}`, at: n.created_at, n })),
    ...rem,
    ...bdays,
    ...awayItems,
  ]
    .filter((i) => !hide.has(i.id))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return {
    items,
    todayISO,
    google: false,
    off,
    seen: marks.seen.filter((id) => items.some((i) => i.id === id)),
    mailProblem: null,
    projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code })),
    people,
    me: auth.user?.id ?? null,
  };
}

export type InboxGoogle = { items: InboxItem[]; seen: string[]; mailProblem: MailProblem | null };

/**
 * Mötesinbjudningar och mejl från Google – hämtas vid sidan av resten av Inbox och fylls på när de kommer.
 * Kortet du dolt filtreras bort här; de du sett skickas med så att de inte lyser.
 */
export async function getInboxGoogle(): Promise<InboxGoogle> {
  const none: InboxGoogle = { items: [], seen: [], mailProblem: null };
  if (!isSupabaseConfigured || !googleConfigured) return none;
  try {
    const [profile, auth, off, marks, tr] = await Promise.all([getCurrentProfile().catch(() => null), getAuth(), offOnce(), hiddenAndSeenOnce(), getT()]);
    if (profile?.user_type === "kund" || !auth.user) return none;
    const offSet = new Set(off);
    if (offSet.has("invites") && offSet.has("mail")) return none;
    const token = await getGoogleAccessToken();
    if (!token) return none;
    const [inv, mails] = await Promise.all([
      offSet.has("invites") ? [] : invites(token, new Date(), tr).catch(() => []),
      offSet.has("mail") ? { items: [], problem: null } : mail(token, tr).catch(() => ({ items: [], problem: "failed" as const })),
    ]);
    const all = [...inv, ...mails.items];
    googleCache.set(auth.user.id, { at: Date.now(), items: all }); // pricken i menyn använder samma färska svar
    const hide = new Set(marks.hidden);
    const items = all.filter((i) => !hide.has(i.id) && isDue(i));
    return { items, seen: marks.seen.filter((id) => items.some((i) => i.id === id)), mailProblem: mails.problem };
  } catch {
    return none;
  }
}

/** Notiserna hämtas en gång per sidladdning, även när både Inbox och pricken i menyn behöver dem. */
const notificationsOnce = cache(getNotifications);
const offOnce = cache(getOff);
const hiddenAndSeenOnce = cache(getHiddenAndSeen);

/**
 * Bara läst/oläst och typ för dina 30 senaste notiser (samma 30 som Inbox visar) – för pricken i menyn.
 * Mycket lättare än hela notislistan med avsändare, ärenden och ledighet.
 */
async function latestNotificationStates(userId: string): Promise<{ id: string; type: AppNotification["type"]; read: boolean }[]> {
  const supabase = await createClient();
  await ensureDeadlineNotifications(supabase, userId);
  const { data } = await supabase.from("notifications").select("id, type, read_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(30);
  return ((data ?? []) as { id: string; type: AppNotification["type"]; read_at: string | null }[]).map((n) => ({ id: n.id, type: n.type, read: Boolean(n.read_at) }));
}

/** Senaste mötesinbjudningar och mejl per användare – bara för pricken i menyn (minne per serverinstans). */
const googleCache = new Map<string, { at: number; items: InboxItem[] }>();
const GOOGLE_CACHE_MS = 5 * 60_000;

const SOURCE = { invite: "invites", meet: "invites", reminder: "reminders", mail: "mail", birthday: "birthdays", away: "away" } as const;

/** Glömmer pricken-minnet för en användare, så att ett Meet-kort som just blivit aktuellt lyser direkt. */
export function forgetInboxGoogleCache(userId: string) {
  googleCache.delete(userId);
}

/**
 * Pricken vid Inbox i menyn: 1 om det finns något du inte sett, annars 0. Visas på varje sida, så den
 * ska vara billig: källorna kollas billigast först och letandet slutar så fort något hittas.
 * Google (mejl och inbjudningar) frågas bara när inget annat lyser, och då högst var femte minut.
 */
export async function getInboxUnread(): Promise<number> {
  try {
    if (!isSupabaseConfigured) return countUnseen(await getInbox()) > 0 ? 1 : 0;
    const [auth, profile, off, marks] = await Promise.all([getAuth(), getCurrentProfile().catch(() => null), offOnce(), hiddenAndSeenOnce()]);
    if (!auth.user) return 0;
    const notis = { items: await latestNotificationStates(auth.user.id) };
    const offSet = new Set(off);
    const hide = new Set(marks.hidden);
    const seen = new Set(marks.seen);
    const customer = profile?.user_type === "kund";

    // 1. Olästa notiser – vanligast och billigast
    const myNotis = customer ? notis.items.filter((n) => CUSTOMER_NOTIFICATIONS.includes(n.type)) : notis.items;
    const unreadNotis = !offSet.has("notifications") && myNotis.some((n) => !n.read && !hide.has(`n-${n.id}`) && !offSet.has(`n:${n.type}`));

    if (unreadNotis) return 1;
    if (customer) return 0; // kunder ser bara notiser

    const unseen = (items: InboxItem[]) =>
      items.some((i) => i.kind !== "notification" && isDue(i) && !hide.has(i.id) && !seen.has(i.id) && !offSet.has(SOURCE[i.kind]));

    // 2. Påminnelse, födelsedagar och ledighet (vår egen databas)
    const tz = await getTimeZone();
    const todayISO = todayInTz(tz);
    const tr = await getT();
    const local = await Promise.all([
      offSet.has("reminders") ? [] : reminders(new Date(), todayISO, tz, tr).catch(() => []),
      offSet.has("birthdays") ? [] : birthdays(todayISO, tz).catch(() => []),
      offSet.has("away") ? [] : away(todayISO, tz).catch(() => []),
    ]);
    if (unseen(local.flat())) return 1;

    // 3. Google – ur minnet om det är färskt
    if (!googleConfigured || (offSet.has("invites") && offSet.has("mail"))) return 0;
    const cached = googleCache.get(auth.user.id);
    if (cached && Date.now() - cached.at < GOOGLE_CACHE_MS) return unseen(cached.items) ? 1 : 0;
    const token = await getGoogleAccessToken();
    if (!token) return 0;
    const now = new Date();
    const [inv, mails] = await Promise.all([
      offSet.has("invites") ? [] : invites(token, now, tr).catch(() => []),
      offSet.has("mail") ? { items: [] } : mail(token, tr).catch(() => ({ items: [] })),
    ]);
    const items = [...inv, ...mails.items];
    googleCache.set(auth.user.id, { at: Date.now(), items });
    return unseen(items) ? 1 : 0;
  } catch {
    return 0;
  }
}

/** Antal du inte sett i en färdig inkorg (demoläget). */
function countUnseen(data: InboxData): number {
  const off = new Set(data.off);
  const seen = new Set(data.seen);
  return data.items.filter((i) => {
    if (i.kind === "notification") return !i.n.read && !off.has("notifications") && !off.has(`n:${i.n.type}`);
    return !seen.has(i.id) && !off.has(SOURCE[i.kind]);
  }).length;
}
