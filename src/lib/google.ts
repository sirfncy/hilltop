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

/** Rättigheter vi ber om. Byggs ut när fler delar (t.ex. Gmail) kopplas in. */
export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.readonly"];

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

type GoogleEvent = {
  id: string;
  summary?: string;
  status?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
};

/**
 * Händelser i den inloggades primära Google-kalender mellan två datum, i samma form som tasks
 * så att veckoplanen kan visa dem. Tom lista om inget är kopplat eller om något går fel.
 */
export async function getCalendarEvents(from: Date, to: Date): Promise<Task[]> {
  if (!isSupabaseConfigured || !googleConfigured) return [];
  const supabase = await createClient();
  const { data: conn } = await supabase.from("google_connections").select("refresh_token").maybeSingle();
  if (!conn) return [];

  const token = await tokenRequest({ refresh_token: conn.refresh_token, grant_type: "refresh_token" });
  if (!token.access_token) {
    console.error("Google: kunde inte förnya åtkomst:", token.error);
    return [];
  }

  const params = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${token.access_token}` },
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
