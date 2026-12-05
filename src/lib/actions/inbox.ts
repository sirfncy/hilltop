"use server";

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getGoogleAccessToken } from "@/lib/google";

type Result = { error?: string };

/** Sparar vad som är bortvalt i Inbox. */
export async function saveInboxPrefs(off: string[]): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Inte inloggad." };
  const clean = off.filter((k) => /^(notifications|invites|reminders|mail|n:[a-z_]+)$/.test(k));
  const { error } = await supabase.from("user_settings").upsert({ user_id: auth.user.id, inbox_prefs: { off: clean } }, { onConflict: "user_id" });
  return error ? { error: "Valet kunde inte sparas." } : {};
}

/** Svarar på en mötesinbjudan i din Google-kalender (organisatören får svaret). */
export async function respondToInvite(eventId: string, response: "accepted" | "tentative" | "declined"): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  if (!/^[\w-]+$/.test(eventId)) return { error: "Ogiltigt möte." };
  const token = await getGoogleAccessToken();
  if (!token) return { error: "Koppla Google under Inställningar först." };
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const got = await fetch(url, { headers, cache: "no-store" });
  if (!got.ok) return { error: "Mötet hittades inte." };
  const event = (await got.json()) as { attendees?: { self?: boolean; responseStatus?: string }[] };
  const attendees = (event.attendees ?? []).map((a) => (a.self ? { ...a, responseStatus: response } : a));
  const res = await fetch(`${url}?sendUpdates=all`, { method: "PATCH", headers, body: JSON.stringify({ attendees }) });
  if (!res.ok) {
    console.error("respondToInvite:", res.status, await res.text());
    return { error: res.status === 403 ? "Koppla om Google under Inställningar för att få svara." : "Svaret kunde inte skickas." };
  }
  return {};
}
