import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { decryptSecret, encryptionConfigured, encryptSecret, isEncrypted } from "@/lib/crypto";
import type { Task } from "@/lib/types";
import { dateInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";

/**
 * Koppling till Google (bara på servern).
 * Nycklarna skapas i Google Cloud Console → APIs & Services → Credentials (OAuth client, typ "Web application").
 */
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? "";
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET ?? "";

export const googleConfigured = Boolean(CLIENT_ID && CLIENT_SECRET);

/**
 * Rättigheter vi ber om: läsa kalendern, skapa möten (inbjudningar med Meet-länk)
 * och läsa mejl (för att Claude ska kunna föreslå ärenden – bara om du slår på det).
 * Har du kopplat innan dessa lades till behöver du koppla om i Inställningar.
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/gmail.readonly",
];

/** Läsa organisationens rumskatalog. Kräver att en Google Workspace-admin godkänner (bara för rumsimport). */
export const DIRECTORY_SCOPE = "https://www.googleapis.com/auth/admin.directory.resource.calendar.readonly";

/** Läsa filer i Google Drive (för projektets Drive-mapp). Begärs bara när någon kopplar en mapp. */
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly";

export const callbackUrl = (origin: string) => `${origin}/api/google/callback`;

export function authUrl(origin: string, state: string, extraScopes: string[] = []) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: callbackUrl(origin),
    response_type: "code",
    scope: [...GOOGLE_SCOPES, ...extraScopes].join(" "),
    access_type: "offline", // ger en refresh token så vi kan läsa utan att du loggar in igen
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = { access_token: string; expires_in?: number; refresh_token?: string; id_token?: string; scope?: string; error?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  // Nätverksfel eller ett svar som inte är JSON ska ge ett vanligt "gick inte", inte en kraschad sida
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...body }),
      cache: "no-store",
    });
    return await res.json();
  } catch {
    return { access_token: "", error: "unreachable" };
  }
}

export const exchangeCode = (code: string, origin: string) =>
  tokenRequest({ code, grant_type: "authorization_code", redirect_uri: callbackUrl(origin) });

/** E-postadressen ur id-token (kommer direkt från Google över https, så den behöver inte verifieras här). */
export function emailFromIdToken(idToken?: string) {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString());
    return typeof payload.email === "string" ? payload.email : null;
  } catch {
    return null;
  }
}

export async function revokeToken(token: string) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => {});
}

export type GoogleConnection = { google_email: string | null; connected_at: string };

/** Den inloggades koppling, eller null. */
export async function getGoogleConnection(): Promise<GoogleConnection | null> {
  if (!isSupabaseConfigured) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("google_connections").select("google_email, connected_at").maybeSingle();
  return data;
}

/**
 * En färsk åtkomstnyckel för den inloggades Google-konto (eller för userId, om
 * en server-klient med full åtkomst skickas med). null om inget är kopplat.
 */
export async function getGoogleAccessToken(
  client?: Awaited<ReturnType<typeof createClient>>,
  userId?: string,
): Promise<string | null> {
  if (!isSupabaseConfigured || !googleConfigured) return null;
  const supabase = client ?? (await createClient());
  let query = supabase.from("google_connections").select("user_id, refresh_token");
  if (userId) query = query.eq("user_id", userId);
  const { data: conn } = await query.maybeSingle();
  if (!conn) return null;
  const stored = conn.refresh_token as string;
  // En åtkomstnyckel gäller i ungefär en timme – återanvänd den i stället för att fråga Google vid varje anrop
  const cacheKey = `${conn.user_id}:${stored}`;
  const cached = accessTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  const token = await tokenRequest({ refresh_token: decryptSecret(stored), grant_type: "refresh_token" });
  // Gammal, okrypterad nyckel: kryptera den nu (om krypteringsnyckel finns)
  if (!isEncrypted(stored) && encryptionConfigured()) {
    await supabase.from("google_connections").update({ refresh_token: encryptSecret(stored) }).eq("user_id", conn.user_id);
  }
  if (!token.access_token) {
    console.error("Google: kunde inte förnya åtkomst:", token.error);
    return null;
  }
  // Fem minuters marginal, så att en nyckel aldrig går ut mitt i en sidladdning
  const lifetime = (token.expires_in ?? 3600) * 1000 - 5 * 60_000;
  if (lifetime > 0) accessTokenCache.set(cacheKey, { token: token.access_token, expiresAt: Date.now() + lifetime });
  return token.access_token;
}

/** Åtkomstnycklar per användare och koppling (minne per serverinstans, bara på servern). */
const accessTokenCache = new Map<string, { token: string; expiresAt: number }>();

/** Vilka rättigheter kopplingen faktiskt har (för att visa "koppla om"). */
export async function getGoogleScopes(accessToken: string): Promise<string[]> {
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`, { cache: "no-store" });
  if (!res.ok) return [];
  const info = (await res.json()) as { scope?: string };
  return info.scope?.split(" ") ?? [];
}

type GoogleEvent = {
  id: string;
  summary?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string; email?: string }[];
  organizer?: { self?: boolean; email?: string };
};

/**
 * Händelser i den inloggades primära Google-kalender mellan två datum, i samma form som tasks
 * så att veckoplanen kan visa dem. Tom lista om inget är kopplat eller om något går fel.
 */
export async function getCalendarEvents(from: Date, to: Date): Promise<Task[]> {
  if (!isSupabaseConfigured || !googleConfigured) return [];
  const supabase = await createClient();
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return [];

  const params = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    console.error("Google Kalender:", res.status, await res.text());
    return [];
  }
  const { items = [] } = (await res.json()) as { items?: GoogleEvent[] };
  const tz = await getTimeZone();

  // Händelser du har bockat av som klara
  const { data: doneRows } = await supabase
    .from("calendar_event_done")
    .select("event_id")
    .in("event_id", items.map((e) => e.id));
  const done = new Set((doneRows ?? []).map((r) => r.event_id));

  return items
    .filter((e) => e.status !== "cancelled" && !e.attendees?.some((a) => a.self && a.responseStatus === "declined"))
    .flatMap((e): Task[] => {
      const allDay = !e.start?.dateTime;
      const startISO = e.start?.dateTime ?? e.start?.date ?? "";
      const base: Task = {
        id: `gcal-${e.id}`,
        title: e.summary || "(Ingen titel)",
        status: done.has(e.id) ? "done" : "todo",
        source: "calendar",
        scheduled_date: allDay ? (e.start?.date ?? null) : toLocalDate(startISO, tz),
        start_at: allDay ? null : startISO,
        end_at: allDay ? null : (e.end?.dateTime ?? null),
        is_event: true,
      };
      // Heldag över flera dagar (t.ex. en konferens mån–ons) visas varje dag. Google anger slutdagen exklusive.
      if (!allDay || !e.start?.date || !e.end?.date) return [base];
      return allDayDates(e.start.date, e.end.date).map((date, i) =>
        i === 0 ? base : { ...base, id: `gcal-${e.id}@${date}`, scheduled_date: date },
      );
    });
}

/** Alla datum från start till (men inte med) slut, YYYY-MM-DD. Högst 60 dagar. */
function allDayDates(start: string, endExclusive: string) {
  const dates: string[] = [];
  for (let d = Date.parse(`${start}T00:00:00Z`), end = Date.parse(`${endExclusive}T00:00:00Z`); d < end && dates.length < 60; d += 86_400_000) {
    dates.push(new Date(d).toISOString().slice(0, 10));
  }
  return dates.length ? dates : [start];
}

/** YYYY-MM-DD i användarens tidszon för en tidpunkt. */
const toLocalDate = (iso: string, tz: string) => dateInTz(iso, tz);

export type Meeting = { id: string; title: string; date: string; hours: number };

/**
 * Möten med minst en person till (du + någon) som är slut, för tidsförslag.
 * Heldagshändelser och möten du tackat nej till räknas inte.
 */
export async function getRecentMeetings(from: Date, to: Date): Promise<Meeting[]> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return [];
  const params = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const { items = [] } = (await res.json()) as { items?: GoogleEvent[] };
  const tz = await getTimeZone();
  return items
    .filter(
      (e) =>
        e.status !== "cancelled" &&
        e.start?.dateTime &&
        e.end?.dateTime &&
        (e.attendees?.length ?? 0) >= 2 &&
        !e.attendees?.some((a) => a.self && a.responseStatus === "declined") &&
        new Date(e.end.dateTime) <= to,
    )
    .map((e) => {
      const minutes = (Date.parse(e.end!.dateTime!) - Date.parse(e.start!.dateTime!)) / 60_000;
      return {
        id: e.id,
        title: e.summary || "(Möte utan titel)",
        date: toLocalDate(e.start!.dateTime!, tz),
        hours: Math.min(24, Math.max(0.25, Math.round(minutes / 15) / 4)),
      };
    });
}

export type MeetingInvite = {
  title: string;
  start: string; // ISO
  end: string; // ISO
  attendees: string[]; // e-post
  /** Mötesrum (Google-resurs) som bokas som deltagare */
  room?: { id: string; name: string } | null;
  description?: string;
  location?: string; // rum eller adress (på plats)
  online: boolean; // true = skapa Google Meet-länk
};

/** Skapar ett möte i din kalender och skickar inbjudan till alla deltagare. */
export async function createMeeting(invite: MeetingInvite): Promise<{ link?: string; meet?: string; error?: string }> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return { error: "Koppla Google under Inställningar först." };
  const tz = await getTimeZone();
  const body = {
    summary: invite.title,
    description: invite.description || undefined,
    location: invite.online ? undefined : invite.room?.name || invite.location || undefined,
    start: { dateTime: invite.start, timeZone: tz },
    end: { dateTime: invite.end, timeZone: tz },
    attendees: [
      ...invite.attendees.map((email) => ({ email })),
      ...(invite.room && !invite.online ? [{ email: invite.room.id, resource: true }] : []),
    ],
    ...(invite.online && {
      conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } },
    }),
  };
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all${invite.online ? "&conferenceDataVersion=1" : ""}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    },
  );
  if (res.status === 403) return { error: "Hilltop får inte skapa möten än. Koppla om Google under Inställningar." };
  if (!res.ok) {
    console.error("Google createMeeting:", res.status);
    return { error: "Mötet kunde inte skapas." };
  }
  const event = (await res.json()) as { htmlLink?: string; hangoutLink?: string };
  return { link: event.htmlLink, meet: event.hangoutLink };
}

type FullEvent = {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  status?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: unknown;
  guestsCanModify?: boolean;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { email?: string; self?: boolean; resource?: boolean; organizer?: boolean; responseStatus?: string; displayName?: string }[];
  organizer?: { self?: boolean; email?: string };
};

/** Ett befintligt möte i din kalender, så som mötesdialogen behöver det. */
export type MeetingEvent = {
  title: string;
  start: string; // ISO
  end: string; // ISO
  attendees: string[];
  room: { id: string; name: string } | null;
  online: boolean;
  description: string;
  /** Bara den som bjöd in (eller om gästerna får ändra) kan flytta och avboka */
  canEdit: boolean;
  link: string | null;
};

const eventUrl = (eventId: string) => `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;

async function fetchEvent(accessToken: string, eventId: string): Promise<FullEvent | null> {
  const res = await fetch(eventUrl(eventId), { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  if (!res.ok) {
    console.error("Google getEvent:", res.status);
    return null;
  }
  return (await res.json()) as FullEvent;
}

/** Hämtar ett möte. null = finns inte, är en heldag eller Google är inte kopplat. */
export async function getMeetingEvent(eventId: string): Promise<MeetingEvent | null> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return null;
  const e = await fetchEvent(accessToken, eventId);
  if (!e || e.status === "cancelled" || !e.start?.dateTime || !e.end?.dateTime) return null;
  const roomRow = e.attendees?.find((a) => a.resource && a.email);
  return {
    title: e.summary ?? "",
    start: e.start.dateTime,
    end: e.end.dateTime,
    attendees: (e.attendees ?? []).filter((a) => !a.self && !a.resource && a.email).map((a) => a.email!.toLowerCase()),
    room: roomRow ? { id: roomRow.email!, name: roomRow.displayName || e.location || roomRow.email! } : null,
    online: Boolean(e.hangoutLink || e.conferenceData),
    description: e.description ?? "",
    canEdit: e.organizer?.self === true || e.guestsCanModify === true,
    link: e.htmlLink ?? null,
  };
}

/**
 * Ändrar ett möte (tid, titel, deltagare, rum, Meet) och skickar uppdateringen till alla.
 * Deltagare som redan svarat behåller sina svar.
 */
export async function updateMeetingEvent(eventId: string, invite: MeetingInvite): Promise<{ error?: string }> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return { error: "Koppla Google under Inställningar först." };
  const current = await fetchEvent(accessToken, eventId);
  if (!current) return { error: "Mötet finns inte längre." };
  const tz = await getTimeZone();
  const old = new Map((current.attendees ?? []).filter((a) => a.email).map((a) => [a.email!.toLowerCase(), a]));
  const attendees = [
    // Du själv (om du står med) ligger kvar
    ...(current.attendees ?? []).filter((a) => a.self),
    ...invite.attendees.map((email) => old.get(email) ?? { email }),
    ...(invite.room && !invite.online ? [old.get(invite.room.id.toLowerCase()) ?? { email: invite.room.id, resource: true }] : []),
  ];
  const hadMeet = Boolean(current.hangoutLink || current.conferenceData);
  const body: Record<string, unknown> = {
    summary: invite.title,
    description: invite.description ?? "",
    location: invite.online ? "" : invite.room?.name || invite.location || "",
    start: { dateTime: invite.start, timeZone: tz },
    end: { dateTime: invite.end, timeZone: tz },
    attendees,
  };
  if (invite.online && !hadMeet) {
    body.conferenceData = { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } };
  }
  if (!invite.online && hadMeet) body.conferenceData = null;
  const res = await fetch(`${eventUrl(eventId)}?sendUpdates=all&conferenceDataVersion=1`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (res.status === 403) return { error: "Bara den som bjöd in kan ändra mötet." };
  if (!res.ok) {
    console.error("Google updateMeeting:", res.status);
    return { error: "Mötet kunde inte ändras." };
  }
  return {};
}

/** Avbokar mötet: tas bort ur kalendern och alla deltagare får en avbokning. */
export async function cancelMeetingEvent(eventId: string): Promise<{ error?: string }> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return { error: "Koppla Google under Inställningar först." };
  const res = await fetch(`${eventUrl(eventId)}?sendUpdates=all`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (res.status === 403) return { error: "Bara den som bjöd in kan avboka mötet." };
  if (!res.ok && res.status !== 410) {
    console.error("Google cancelMeeting:", res.status);
    return { error: "Mötet kunde inte avbokas." };
  }
  return {};
}

/** Mötesrum. id = rummets adress i Google Kalender (…@resource.calendar.google.com). */
export type MeetingRoom = { id: string; name: string; location?: string | null; capacity?: number | null };

/**
 * Mötesrum som finns i din Google-kalenderlista (rum i organisationen har adresser
 * som slutar på resource.calendar.google.com). Tom lista om inget är kopplat.
 */
export async function getMeetingRooms(): Promise<MeetingRoom[]> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return [];
  const res = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=freeBusyReader&maxResults=250", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    console.error("Google getMeetingRooms:", res.status);
    return [];
  }
  const data = (await res.json()) as { items?: { id: string; summary?: string; summaryOverride?: string }[] };
  return (data.items ?? [])
    .filter((c) => c.id.endsWith("@resource.calendar.google.com"))
    .map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || "Rum" }))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

export type BusyResult = {
  /** Kalendrar (e-post/rum) som har något bokat under tiden, med de bokade tiderna */
  busy: { id: string; periods: { start: string; end: string }[] }[];
  /** Kalendrar vi inte får se (t.ex. personer utanför organisationen) */
  unknown: string[];
};

/**
 * Ledig/upptagen för personer och rum under en tid. Fungerar för alla i samma
 * Google Workspace-organisation och för rum. Andra hamnar i `unknown`.
 */
export async function getBusy(ids: string[], start: string, end: string): Promise<BusyResult | null> {
  if (ids.length === 0) return { busy: [], unknown: [] };
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return null;
  const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ timeMin: start, timeMax: end, timeZone: await getTimeZone(), items: ids.map((id) => ({ id })) }),
    cache: "no-store",
  });
  if (!res.ok) {
    console.error("Google getBusy:", res.status);
    return null;
  }
  const data = (await res.json()) as {
    calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
  };
  const result: BusyResult = { busy: [], unknown: [] };
  for (const id of ids) {
    const cal = data.calendars?.[id];
    if (!cal || cal.errors?.length) result.unknown.push(id);
    else if (cal.busy?.length) result.busy.push({ id, periods: cal.busy });
  }
  return result;
}

// ---------- Google Drive ----------

export type DriveFile = {
  id: string;
  name: string;
  url: string;
  kind: "doc" | "sheet" | "slides" | "folder" | "pdf" | "image" | "other";
  /** Undermapp(ar) filen ligger i, t.ex. "Design / Skisser". Tom = direkt i mappen. */
  path: string;
  modified: string | null;
};

/** Mapp-id ur en länk (https://drive.google.com/drive/folders/<id>) eller ett id som klistrats in direkt. */
export function driveFolderId(input: string): string | null {
  const text = input.trim();
  const fromUrl = /\/folders\/([\w-]{10,})/.exec(text) ?? /[?&]id=([\w-]{10,})/.exec(text);
  if (fromUrl) return fromUrl[1];
  return /^[\w-]{10,}$/.test(text) ? text : null;
}

const FOLDER = "application/vnd.google-apps.folder";

function driveKind(mime: string): DriveFile["kind"] {
  if (mime === FOLDER) return "folder";
  if (mime === "application/vnd.google-apps.document") return "doc";
  if (mime === "application/vnd.google-apps.spreadsheet") return "sheet";
  if (mime === "application/vnd.google-apps.presentation") return "slides";
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  return "other";
}

type DriveItem = { id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime?: string };

async function driveGet<T>(token: string, path: string, params: Record<string, string>): Promise<{ ok: true; data: T } | { ok: false; status: number; reason?: string }> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
    const reason = body?.error?.errors?.[0]?.reason;
    // Saknad Drive-behörighet är ett väntat läge (sidan ber om den) – inget fel att larma om
    if (res.status === 403 && reason === "insufficientPermissions") console.info("Google Drive: behörighet saknas");
    else console.error(`Google Drive ${res.status} (${reason ?? "okänd orsak"}):`, body?.error?.message);
    return { ok: false, status: res.status, reason };
  }
  return { ok: true, data: (await res.json()) as T };
}

/** Mappens namn, eller null om den inte går att läsa. */
export async function getDriveFolderName(token: string, folderId: string): Promise<string | null> {
  const res = await driveGet<DriveItem>(token, `files/${encodeURIComponent(folderId)}`, { fields: "id,name,mimeType", supportsAllDrives: "true" });
  return res.ok && res.data.mimeType === FOLDER ? res.data.name : null;
}

/**
 * Alla filer i en Drive-mapp och dess undermappar (högst 4 nivåer och 300 filer).
 * error: "no_access" = kopplingen saknar Drive-behörighet, "not_found" = mappen finns inte/inte delad.
 */
export async function listDriveFolder(
  token: string,
  folderId: string,
): Promise<{ files: DriveFile[]; error?: "no_access" | "not_found" | "failed" }> {
  const files: DriveFile[] = [];
  const queue: { id: string; path: string; depth: number }[] = [{ id: folderId, path: "", depth: 0 }];
  while (queue.length && files.length < 300) {
    const folder = queue.shift()!;
    let pageToken = "";
    do {
      const res = await driveGet<{ files: DriveItem[]; nextPageToken?: string }>(token, "files", {
        q: `'${folder.id.replace(/'/g, "")}' in parents and trashed = false`,
        fields: "nextPageToken, files(id, name, mimeType, webViewLink, modifiedTime)",
        orderBy: "folder,name",
        pageSize: "200",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        ...(pageToken && { pageToken }),
      });
      if (!res.ok) {
        if (folder.depth > 0) break; // en undermapp som inte går att läsa hoppas över
        // Drive API avstängt i Google Cloud (inte användarens fel) → "failed", inte "ge behörighet"
        if (res.reason === "accessNotConfigured" || res.reason === "SERVICE_DISABLED") return { files: [], error: "failed" };
        return { files: [], error: res.status === 403 || res.status === 401 ? "no_access" : res.status === 404 ? "not_found" : "failed" };
      }
      for (const item of res.data.files) {
        if (item.mimeType === FOLDER) {
          if (folder.depth < 3) queue.push({ id: item.id, path: folder.path ? `${folder.path} / ${item.name}` : item.name, depth: folder.depth + 1 });
          continue;
        }
        files.push({
          id: item.id,
          name: item.name,
          url: item.webViewLink ?? `https://drive.google.com/file/d/${item.id}/view`,
          kind: driveKind(item.mimeType),
          path: folder.path,
          modified: item.modifiedTime ?? null,
        });
      }
      pageToken = res.data.nextPageToken ?? "";
    } while (pageToken && files.length < 300);
  }
  return { files };
}
