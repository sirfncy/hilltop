"use server";

import { safeFetch } from "@/lib/safeFetch";
import { revalidatePath } from "next/cache";
import { cancelMeetingEvent, createMeeting, getBusy, getGoogleAccessToken, getMeetingEvent, getMeetingRooms, googleConfigured, updateMeetingEvent, type BusyResult, type MeetingRoom } from "@/lib/google";
import { forgetInboxGoogleCache } from "@/lib/data/inbox";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuth } from "@/lib/supabase/server";
import { getRooms } from "@/lib/data/rooms";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { ROOM_SYNC_MAX_AGE_MS, syncRooms } from "@/lib/rooms";
import { clockInTz, dateInTz, zonedToUtc } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { getT } from "@/lib/locale";

/** Rummen hämtas om från Google (med samma admins koppling) om listan är äldre än ett dygn. */
async function refreshRoomsIfOld() {
  if (!serviceConfigured) return;
  const svc = createServiceClient();
  const { data } = await svc.from("room_sync").select("synced_by, synced_at").maybeSingle();
  if (!data?.synced_by || !data.synced_at) return;
  if (Date.now() - new Date(data.synced_at).getTime() < ROOM_SYNC_MAX_AGE_MS) return;
  await syncRooms(svc, data.synced_by).catch(() => null);
}

export type MeetingInput = {
  title: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM
  end: string; // HH:MM
  attendees: string[];
  description: string;
  online: boolean;
  location: string;
  room?: MeetingRoom | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Dag + klockslag i användarens tidszon → exakt tidpunkt (UTC). */
async function localISO(date: string, time: string) {
  return zonedToUtc(date, time, await getTimeZone());
}

type Tr = Awaited<ReturnType<typeof getT>>;

/** Gemensam kontroll för nya och ändrade möten. Returnerar ett fel eller rensade deltagare. */
function checkMeeting(input: MeetingInput, tr: Tr): { error: string } | { attendees: string[] } {
  if (!input.title.trim()) return { error: tr("Ge mötet en titel.") };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) {
    return { error: tr("Välj dag och tid.") };
  }
  if (input.end <= input.start) return { error: tr("Mötet måste sluta efter att det börjar.") };
  const attendees = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const bad = attendees.find((a) => !EMAIL.test(a));
  if (bad) return { error: tr("”{bad}” är ingen e-postadress.", { bad }) };
  if (attendees.length === 0) return { error: tr("Lägg till minst en deltagare.") };
  return { attendees };
}

/** Tid som mötet självt redan tar – räknas inte som krock när man flyttar eller ändrar det. */
type Ignore = { start: string; end: string } | null | undefined;
const outside = (ignore: Ignore) => (p: { start: string; end: string }) =>
  !ignore || Date.parse(p.start) < Date.parse(ignore.start) || Date.parse(p.end) > Date.parse(ignore.end);

/** Är rummet bokat (av något annat än mötet självt)? */
async function roomBusy(room: MeetingRoom, start: string, end: string, ignore?: Ignore) {
  const busy = await getBusy([room.id], start, end);
  return Boolean(busy?.busy.some((b) => b.periods.some(outside(ignore))));
}

/** Skapar mötet i Google Kalender och skickar inbjudan. Digitalt = Google Meet-länk. */
export async function sendMeetingInvite(input: MeetingInput): Promise<{ error?: string; meet?: string; link?: string }> {
  const tr = await getT();
  const checked = checkMeeting(input, tr);
  if ("error" in checked) return checked;
  const { attendees } = checked;
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inga möten skickas.") };

  const start = await localISO(input.date, input.start);
  const end = await localISO(input.date, input.end);
  if (Date.parse(start) < Date.now() - 15 * 60_000) return { error: tr("Tiden har redan passerat. Välj en senare tid.") };
  // Ett rum får aldrig dubbelbokas: kolla igen precis före bokningen, ifall någon hann före
  if (!input.online && input.room && (await roomBusy(input.room, start, end))) {
    return { error: tr("{room} är redan bokat den tiden. Välj ett annat rum eller en annan tid.", { room: input.room.name }) };
  }

  const res = await createMeeting({
    title: input.title.trim(),
    start,
    end,
    attendees,
    description: input.description.trim(),
    location: input.location.trim(),
    online: input.online,
    room: input.online ? null : (input.room ?? null),
  });
  if (!res.error) revalidatePath("/veckoplan");
  return res.error ? { ...res, error: tr(res.error) } : res;
}

export type MeetingDetails = {
  title: string;
  date: string;
  start: string;
  end: string;
  /** Mötets nuvarande tid (UTC) – räknas inte som krock när det flyttas */
  original: { start: string; end: string };
  attendees: string[];
  room: MeetingRoom | null;
  online: boolean;
  description: string;
  canEdit: boolean;
  link: string | null;
};

/** Hämtar ett befintligt möte för redigering. Id = Google-händelsens id. */
export async function loadMeeting(eventId: string): Promise<MeetingDetails | { error: string }> {
  const tr = await getT();
  const tz = await getTimeZone();
  if (!isSupabaseConfigured) {
    // Demoläge: ett påhittat digitalt möte med Anna, så att dialogen går att prova
    return { title: "", date: "", start: "", end: "", original: { start: "", end: "" }, attendees: ["anna@example.com"], room: null, online: true, description: "", canEdit: true, link: null };
  }
  if (!eventId || eventId.length > 1024) return { error: tr("Mötet finns inte längre.") };
  const e = await getMeetingEvent(eventId);
  if (!e) return { error: tr("Mötet finns inte längre.") };
  return {
    title: e.title,
    date: dateInTz(e.start, tz),
    start: clockInTz(e.start, tz),
    end: clockInTz(e.end, tz),
    original: { start: e.start, end: e.end },
    attendees: e.attendees,
    room: e.room,
    online: e.online,
    description: e.description,
    canEdit: e.canEdit,
    link: e.link,
  };
}

/** Sparar ändringar i ett möte (t.ex. ny tid) och skickar uppdateringen till alla deltagare. */
export async function updateMeeting(eventId: string, input: MeetingInput): Promise<{ error?: string }> {
  const tr = await getT();
  const checked = checkMeeting(input, tr);
  if ("error" in checked) return checked;
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inga möten ändras.") };
  const current = await getMeetingEvent(eventId);
  if (!current) return { error: tr("Mötet finns inte längre.") };
  if (!current.canEdit) return { error: tr("Bara den som bjöd in kan ändra mötet.") };

  const start = await localISO(input.date, input.start);
  const end = await localISO(input.date, input.end);
  const moved = Date.parse(start) !== Date.parse(current.start);
  if (moved && Date.parse(start) < Date.now() - 15 * 60_000) return { error: tr("Tiden har redan passerat. Välj en senare tid.") };
  if (!input.online && input.room && (await roomBusy(input.room, start, end, { start: current.start, end: current.end }))) {
    return { error: tr("{room} är redan bokat den tiden. Välj ett annat rum eller en annan tid.", { room: input.room.name }) };
  }
  const res = await updateMeetingEvent(eventId, {
    title: input.title.trim(),
    start,
    end,
    attendees: checked.attendees,
    description: input.description.trim(),
    location: input.location.trim(),
    online: input.online,
    room: input.online ? null : (input.room ?? null),
  });
  if (res.error) return { error: tr(res.error) };
  revalidatePath("/veckoplan");
  return {};
}

/** Avbokar mötet – alla deltagare får en avbokning från Google. */
export async function cancelMeeting(eventId: string): Promise<{ error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inga möten ändras.") };
  const res = await cancelMeetingEvent(eventId);
  if (res.error) return { error: tr(res.error) };
  revalidatePath("/veckoplan");
  return {};
}

/** Rum att välja bland vid "På plats": de admin lagt in, plus rum i din egen Google-kalenderlista. */
export async function listMeetingRooms(): Promise<MeetingRoom[]> {
  if (isSupabaseConfigured) {
    const data = await getAuth();
    if (!data.user) return [];
  }
  await refreshRoomsIfOld();
  const [saved, own] = await Promise.all([getRooms(), isSupabaseConfigured ? getMeetingRooms() : Promise.resolve([])]);
  const rooms: MeetingRoom[] = saved.map((r) => ({ id: r.resource_email, name: r.name, location: r.location, capacity: r.capacity }));
  for (const r of own) if (!rooms.some((x) => x.id === r.id)) rooms.push(r);
  return rooms.sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

export type Availability = {
  /** Upptagna deltagare/rum med tiderna de är bokade, t.ex. "10:00–11:00" */
  busy: { id: string; times: string[] }[];
  /** Som vi inte kan se kalendern för (utanför organisationen) */
  unknown: string[];
  /** Hur många kalendrar som kollades */
  checked: number;
  /** Lediga tider samma dag, nära den valda och lika långa – när någon är upptagen */
  suggestions: { start: string; end: string }[];
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * Upp till tre lediga tider samma dag med samma längd, närmast den valda först (i kvartar, inom 08–18
 * eller mötets egen tid om den ligger utanför). Inga tider som redan har passerat.
 */
function freeSlots(date: string, start: string, end: string, tz: string, periods: { start: string; end: string }[]) {
  const from = toMin(start);
  const length = toMin(end) - from;
  const first = Math.min(8 * 60, from);
  const last = Math.max(18 * 60, toMin(end)) - length;
  const busy = periods.map((p) => ({ s: Date.parse(p.start), e: Date.parse(p.end) }));
  const now = Date.now();
  const candidates: number[] = [];
  for (let m = Math.ceil(first / 15) * 15; m <= last; m += 15) if (m !== from) candidates.push(m);
  candidates.sort((a, b) => Math.abs(a - from) - Math.abs(b - from) || b - a);
  const out: { start: string; end: string }[] = [];
  for (const m of candidates) {
    const s = Date.parse(zonedToUtc(date, toClock(m), tz));
    const e = Date.parse(zonedToUtc(date, toClock(m + length), tz));
    if (s < now || busy.some((b) => b.s < e && b.e > s)) continue;
    out.push({ start: toClock(m), end: toClock(m + length) });
    if (out.length === 3) break;
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}


/** Kollar om deltagare och rum redan är bokade under mötets tid, och föreslår lediga tider i närheten. null = går inte att kolla just nu. */
export async function checkAvailability(input: {
  date: string;
  start: string;
  end: string;
  attendees: string[];
  roomId?: string | null;
  /** Mötet som redigeras – dess egen tid är inte en krock */
  ignore?: { start: string; end: string } | null;
}): Promise<Availability | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) return null;
  if (input.end <= input.start) return null;
  const ids = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter((a) => EMAIL.test(a)))].slice(0, 40);
  if (input.roomId) ids.push(input.roomId);
  if (ids.length === 0) return null;
  const tz = await getTimeZone();
  const clock = (iso: string) => clockInTz(iso, tz);

  // Hela arbetsdagen hämtas på en gång, så att samma svar räcker för både krockar och förslag
  const dayFrom = toClock(Math.min(8 * 60, toMin(input.start)));
  const dayTo = toClock(Math.max(18 * 60, toMin(input.end)));
  let res: BusyResult | null;
  if (!isSupabaseConfigured) {
    // Demoläge: första deltagaren är alltid upptagen 09:00–11:00, så att varningen och förslagen syns
    const demo = [{ start: zonedToUtc(input.date, "09:00", tz), end: zonedToUtc(input.date, "11:00", tz) }];
    res = { busy: ids[0] && ids[0] !== input.roomId ? [{ id: ids[0], periods: demo }] : [], unknown: [] };
  } else res = await getBusy(ids, zonedToUtc(input.date, dayFrom, tz), zonedToUtc(input.date, dayTo, tz));
  if (!res) return null;

  const meetFrom = Date.parse(zonedToUtc(input.date, input.start, tz));
  const meetTo = Date.parse(zonedToUtc(input.date, input.end, tz));
  const overlaps = (p: { start: string; end: string }) => Date.parse(p.start) < meetTo && Date.parse(p.end) > meetFrom;
  const own = outside(input.ignore);
  res = { ...res, busy: res.busy.map((b) => ({ ...b, periods: b.periods.filter(own) })) };
  const busy = res.busy
    .map((b) => ({ id: b.id, periods: b.periods.filter(overlaps) }))
    .filter((b) => b.periods.length > 0)
    .map((b) => ({ id: b.id, times: b.periods.map((p) => `${clock(p.start)}–${clock(p.end)}`) }));
  return {
    busy,
    unknown: res.unknown,
    checked: ids.length,
    suggestions: busy.length ? freeSlots(input.date, input.start, input.end, tz, res.busy.flatMap((b) => b.periods)) : [],
  };
}

/** Demoläge: Stora rummet är alltid upptaget, så att spärren syns */
const DEMO_BUSY_ROOM = "stora@resource.calendar.google.com";

/** Vilka av rummen som redan är bokade under mötets tid. null = går inte att kolla just nu. */
export async function busyRooms(input: {
  date: string;
  start: string;
  end: string;
  roomIds: string[];
  ignore?: { start: string; end: string } | null;
}): Promise<string[] | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) return null;
  if (input.end <= input.start) return null;
  const ids = [...new Set(input.roomIds)].slice(0, 50);
  if (!isSupabaseConfigured) return ids.filter((id) => id === DEMO_BUSY_ROOM);
  if (ids.length === 0) return [];
  const tz = await getTimeZone();
  const res = await getBusy(ids, zonedToUtc(input.date, input.start, tz), zonedToUtc(input.date, input.end, tz));
  return res ? res.busy.filter((b) => b.periods.some(outside(input.ignore))).map((b) => b.id) : null;
}


export type SoonMeet = { id: string; title: string; start: string; link: string };

/**
 * Nästa digitala möte som börjar inom 17 minuter (eller just har börjat), för Meet-notisen i Inbox.
 * Webbläsaren frågar var femte minut och väntar själv in rätt minut (MeetReminder). null = inget möte på gång.
 */
export async function nextMeet(): Promise<SoonMeet | null> {
  if (!isSupabaseConfigured || !googleConfigured) return null;
  const auth = await getAuth();
  if (!auth.user) return null;
  const token = await getGoogleAccessToken();
  if (!token) return null;
  const now = Date.now();
  const params = new URLSearchParams({
    timeMin: new Date(now).toISOString(),
    timeMax: new Date(now + 17 * 60_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "10",
  });
  const res = await safeFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  type E = { id: string; summary?: string; status?: string; hangoutLink?: string; start?: { dateTime?: string }; attendees?: { self?: boolean; responseStatus?: string }[] };
  const { items = [] } = (await res.json()) as { items?: E[] };
  const e = items.find(
    (x) =>
      x.status !== "cancelled" &&
      x.hangoutLink &&
      x.start?.dateTime &&
      Date.parse(x.start.dateTime) > now - 5 * 60_000 &&
      !x.attendees?.some((a) => a.self && a.responseStatus === "declined"),
  );
  if (!e) return null;
  forgetInboxGoogleCache(auth.user.id); // pricken vid Inbox ska lysa direkt
  return { id: `meet-${e.id}-${e.start!.dateTime}`, title: e.summary || "", start: e.start!.dateTime!, link: e.hangoutLink! };
}
