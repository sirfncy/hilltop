"use server";

import { revalidatePath } from "next/cache";
import { createMeeting, getBusy, getMeetingRooms, type MeetingRoom } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuth } from "@/lib/supabase/server";
import { getRooms } from "@/lib/data/rooms";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { ROOM_SYNC_MAX_AGE_MS, syncRooms } from "@/lib/rooms";
import { clockInTz, zonedToUtc } from "@/lib/timezone";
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

/** Skapar mötet i Google Kalender och skickar inbjudan. Digitalt = Google Meet-länk. */
export async function sendMeetingInvite(input: MeetingInput): Promise<{ error?: string; meet?: string; link?: string }> {
  const tr = await getT();
  if (!input.title.trim()) return { error: tr("Ge mötet en titel.") };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) {
    return { error: tr("Välj dag och tid.") };
  }
  if (input.end <= input.start) return { error: tr("Mötet måste sluta efter att det börjar.") };
  const attendees = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const bad = attendees.find((a) => !EMAIL.test(a));
  if (bad) return { error: tr("”{bad}” är ingen e-postadress.", { bad }) };
  if (attendees.length === 0) return { error: tr("Lägg till minst en deltagare.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inga möten skickas.") };

  const start = await localISO(input.date, input.start);
  const end = await localISO(input.date, input.end);
  // Ett rum får aldrig dubbelbokas: kolla igen precis före bokningen, ifall någon hann före
  if (!input.online && input.room) {
    const busy = await getBusy([input.room.id], start, end);
    if (busy?.busy.length) return { error: tr("{room} är redan bokat den tiden. Välj ett annat rum eller en annan tid.", { room: input.room.name }) };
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
};


/** Kollar om deltagare och rum redan är bokade under mötets tid. null = går inte att kolla just nu. */
export async function checkAvailability(input: {
  date: string;
  start: string;
  end: string;
  attendees: string[];
  roomId?: string | null;
}): Promise<Availability | null> {
  if (!isSupabaseConfigured) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) return null;
  if (input.end <= input.start) return null;
  const ids = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter((a) => EMAIL.test(a)))].slice(0, 40);
  if (input.roomId) ids.push(input.roomId);
  const tz = await getTimeZone();
  const res = await getBusy(ids, zonedToUtc(input.date, input.start, tz), zonedToUtc(input.date, input.end, tz));
  if (!res) return null;
  const clock = (iso: string) => clockInTz(iso, tz);
  return {
    busy: res.busy.map((b) => ({ id: b.id, times: b.periods.map((p) => `${clock(p.start)}–${clock(p.end)}`) })),
    unknown: res.unknown,
    checked: ids.length,
  };
}

/** Demoläge: Stora rummet är alltid upptaget, så att spärren syns */
const DEMO_BUSY_ROOM = "stora@resource.calendar.google.com";

/** Vilka av rummen som redan är bokade under mötets tid. null = går inte att kolla just nu. */
export async function busyRooms(input: { date: string; start: string; end: string; roomIds: string[] }): Promise<string[] | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) return null;
  if (input.end <= input.start) return null;
  const ids = [...new Set(input.roomIds)].slice(0, 50);
  if (!isSupabaseConfigured) return ids.filter((id) => id === DEMO_BUSY_ROOM);
  if (ids.length === 0) return [];
  const tz = await getTimeZone();
  const res = await getBusy(ids, zonedToUtc(input.date, input.start, tz), zonedToUtc(input.date, input.end, tz));
  return res ? res.busy.map((b) => b.id) : null;
}
