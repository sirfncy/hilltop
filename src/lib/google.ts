import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Task } from "@/lib/types";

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

export const callbackUrl = (origin: string) => `${origin}/api/google/callback`;

export function authUrl(origin: string, state: string) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: callbackUrl(origin),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline", // ger en refresh token så vi kan läsa utan att du loggar in igen
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = { access_token: string; refresh_token?: string; id_token?: string; scope?: string; error?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...body }),
    cache: "no-store",
  });
  return res.json();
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
  let query = supabase.from("google_connections").select("refresh_token");
  if (userId) query = query.eq("user_id", userId);
  const { data: conn } = await query.maybeSingle();
  if (!conn) return null;
  const token = await tokenRequest({ refresh_token: conn.refresh_token, grant_type: "refresh_token" });
  if (!token.access_token) {
    console.error("Google: kunde inte förnya åtkomst:", token.error);
    return null;
  }
  return token.access_token;
}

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

  // Händelser du har bockat av som klara
  const { data: doneRows } = await supabase
    .from("calendar_event_done")
    .select("event_id")
    .in("event_id", items.map((e) => e.id));
  const done = new Set((doneRows ?? []).map((r) => r.event_id));

  return items
    .filter((e) => e.status !== "cancelled" && !e.attendees?.some((a) => a.self && a.responseStatus === "declined"))
    .map((e): Task => {
      const allDay = !e.start?.dateTime;
      const startISO = e.start?.dateTime ?? e.start?.date ?? "";
      return {
        id: `gcal-${e.id}`,
        title: e.summary || "(Ingen titel)",
        status: done.has(e.id) ? "done" : "todo",
        source: "calendar",
        scheduled_date: allDay ? (e.start?.date ?? null) : toLocalDate(startISO),
        start_at: allDay ? null : startISO,
        end_at: allDay ? null : (e.end?.dateTime ?? null),
        is_event: true,
      };
    });
}

/** YYYY-MM-DD i svensk tid för en tidpunkt. */
function toLocalDate(iso: string) {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
}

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
        date: toLocalDate(e.start!.dateTime!),
        hours: Math.min(24, Math.max(0.25, Math.round(minutes / 15) / 4)),
      };
    });
}

export type MeetingInvite = {
  title: string;
  start: string; // ISO
  end: string; // ISO
  attendees: string[]; // e-post
  description?: string;
  location?: string; // rum eller adress (på plats)
  online: boolean; // true = skapa Google Meet-länk
};

/** Skapar ett möte i din kalender och skickar inbjudan till alla deltagare. */
export async function createMeeting(invite: MeetingInvite): Promise<{ link?: string; meet?: string; error?: string }> {
  const accessToken = await getGoogleAccessToken();
  if (!accessToken) return { error: "Koppla Google under Inställningar först." };
  const body = {
    summary: invite.title,
    description: invite.description || undefined,
    location: invite.online ? undefined : invite.location || undefined,
    start: { dateTime: invite.start, timeZone: "Europe/Stockholm" },
    end: { dateTime: invite.end, timeZone: "Europe/Stockholm" },
    attendees: invite.attendees.map((email) => ({ email })),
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
