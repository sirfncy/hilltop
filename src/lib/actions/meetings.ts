"use server";

import { revalidatePath } from "next/cache";
import { createMeeting, getBusy, getMeetingRooms, type MeetingRoom } from "@/lib/google";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getRooms } from "@/lib/data/rooms";
import { featureOn } from "@/lib/integrations";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { ROOM_SYNC_MAX_AGE_MS, syncRooms } from "@/lib/rooms";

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

/** Svensk lokal tid → ISO med rätt tidszon (sommar/vintertid). */
function stockholmISO(date: string, time: string) {
  const guess = new Date(`${date}T${time}:00Z`);
  const local = new Date(guess.toLocaleString("en-US", { timeZone: "Europe/Stockholm" }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (local.getTime() - utc.getTime())).toISOString();
}

/** Skapar mötet i Google Kalender och skickar inbjudan. Digitalt = Google Meet-länk. */
export async function sendMeetingInvite(input: MeetingInput): Promise<{ error?: string; meet?: string; link?: string }> {
  if (!input.title.trim()) return { error: "Ge mötet en titel." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) {
    return { error: "Välj dag och tid." };
  }
  if (input.end <= input.start) return { error: "Mötet måste sluta efter att det börjar." };
  const attendees = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter(Boolean))];
  const bad = attendees.find((a) => !EMAIL.test(a));
  if (bad) return { error: `”${bad}” är ingen e-postadress.` };
  if (attendees.length === 0) return { error: "Lägg till minst en deltagare." };
  if (!isSupabaseConfigured) return { error: "Demoläge – inga möten skickas." };

  const res = await createMeeting({
    title: input.title.trim(),
    start: stockholmISO(input.date, input.start),
    end: stockholmISO(input.date, input.end),
    attendees,
    description: input.description.trim(),
    location: input.location.trim(),
    online: input.online,
    room: input.online ? null : (input.room ?? null),
  });
  if (!res.error) revalidatePath("/veckoplan");
  return res;
}

/** Rum att välja bland vid "På plats": de admin lagt in, plus rum i din egen Google-kalenderlista. */
export async function listMeetingRooms(): Promise<MeetingRoom[]> {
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

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("sv-SE", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit" });

/** Kollar om deltagare och rum redan är bokade under mötets tid. null = går inte att kolla just nu. */
export async function checkAvailability(input: {
  date: string;
  start: string;
  end: string;
  attendees: string[];
  roomId?: string | null;
}): Promise<Availability | null> {
  if (!isSupabaseConfigured || !(await featureOn("calendar_busy"))) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.start) || !/^\d{2}:\d{2}$/.test(input.end)) return null;
  if (input.end <= input.start) return null;
  const ids = [...new Set(input.attendees.map((a) => a.trim().toLowerCase()).filter((a) => EMAIL.test(a)))].slice(0, 40);
  if (input.roomId) ids.push(input.roomId);
  const res = await getBusy(ids, stockholmISO(input.date, input.start), stockholmISO(input.date, input.end));
  if (!res) return null;
  return {
    busy: res.busy.map((b) => ({ id: b.id, times: b.periods.map((p) => `${clock(p.start)}–${clock(p.end)}`) })),
    unknown: res.unknown,
    checked: ids.length,
  };
}
