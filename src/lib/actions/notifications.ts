"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { ensureDeadlineNotifications } from "@/lib/deadlines";
import type { Reaction } from "@/lib/types";
import { getOff } from "@/lib/data/inbox";

export type NotificationType =
  | "assigned"
  | "mention"
  | "comment"
  | "deadline"
  | "task_updated"
  | "time_approval"
  | "absence_request"
  | "absence_decided"
  | "absence_cancelled";

export type AppNotification = {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  task_id: string | null;
  note_id?: string | null;
  project_id: string | null;
  actor_name: string | null;
  created_at: string;
  read: boolean;
  /** Ledighetsansökan som notisen gäller (admin kan besluta direkt i notisen) */
  absence: { id: string; status: "pending" | "approved" | "rejected"; decision_note?: string | null } | null;
  /** Kommentaren notisen gäller, med reaktioner (bara kommentar- och omnämnandenotiser) */
  comment?: { id: string; body: string; reactions: Reaction[] } | null;
  actor_avatar?: string | null;
  /** Ärendets titel och början av beskrivningen, för notiser som gäller ett ärende */
  task_title?: string | null;
  task_key?: string | null;
  task_status?: "inbox" | "todo" | "in_progress" | "done" | null;
  task_description?: string | null;
};

/**
 * Dina senaste notiser. Skapar samtidigt dagens deadline-notiser
 * (ärenden tilldelade dig med deadline idag) – därför behövs ingen schemalagd körning.
 */
export async function getNotifications(): Promise<{ items: AppNotification[]; unread: number }> {
  if (!isSupabaseConfigured) return { items: [], unread: 0 };
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { items: [], unread: 0 };
  await ensureDeadlineNotifications(supabase, auth.user.id);
  const base = "id, type, title, body, task_id, project_id, created_at, read_at, actor:profiles!notifications_actor_id_fkey(full_name, email, avatar_url)";
  const query = (sel: string) => supabase.from("notifications").select(sel).eq("user_id", auth.user!.id).order("created_at", { ascending: false }).limit(30);
  let { data, error } = await query(`${base}, note_id, absence:absence_requests(id, status, decision_note)`);
  if (error) ({ data, error } = await query(`${base}, note_id, absence:absence_requests(id, status)`)); // innan migrationen för anledning är körd
  if (error) ({ data, error } = await query(`${base}, absence:absence_requests(id, status)`)); // innan anteckningsmigrationen är körd
  if (error) ({ data, error } = await query(base)); // innan migrationen för ledighetsnotiser är körd
  if (error || !data) {
    console.error("getNotifications:", error?.message);
    return { items: [], unread: 0 };
  }
  type Row = {
    id: string;
    type: string;
    title: string;
    body: string | null;
    task_id: string | null;
    note_id?: string | null;
    project_id: string | null;
    created_at: string;
    read_at: string | null;
    actor: unknown;
    absence?: unknown;
  };
  const items = (data as unknown as Row[]).map((n) => {
    const a = n.actor as { full_name: string | null; email: string | null; avatar_url: string | null } | null;
    return {
      id: n.id,
      type: n.type as NotificationType,
      title: n.title,
      body: n.body,
      task_id: n.task_id,
      note_id: n.note_id ?? null,
      project_id: n.project_id,
      actor_name: a ? (a.full_name ?? a.email) : null,
      actor_avatar: a?.avatar_url ?? null,
      created_at: n.created_at,
      read: Boolean(n.read_at),
      absence: (n.absence as AppNotification["absence"] | undefined) ?? null,
    };
  });
  return { items, unread: items.filter((n) => !n.read).length };
}

/** Markerar en notis (eller alla, om id saknas) som läst. */
export async function markNotificationsRead(id?: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const supabase = await createClient();
  let q = supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (id) q = q.eq("id", id);
  const { error } = await q;
  if (error) console.error("markNotificationsRead:", error.message);
  // En enskild notis markeras när man för musen över den – Inbox släcker den och pricken direkt i webbläsaren,
  // så sidan laddas inte om (det skulle räkna om hela Inbox med Gmail och Kalender vid varje hovring)
  else if (!id) revalidatePath("/", "layout");
}

/** Tar bort de notiser du ser (id från databasen). RLS gör att man bara når sina egna. */
export async function deleteNotifications(ids: string[]): Promise<{ error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const clean = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 500);
  if (clean.length === 0) return {};
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const { error } = await supabase.from("notifications").delete().eq("user_id", auth.user.id).in("id", clean);
  if (error) {
    console.error("deleteNotifications:", error.message);
    return { error: tr("Det gick inte att rensa.") };
  }
  revalidatePath("/", "layout");
  return {};
}

type NewNotifications = { items: { id: string; title: string; body: string | null }[]; cursor: string };

/**
 * Olästa notiser som kommit efter `since` – för skrivbordsappens notiser (DesktopBridge).
 * Bara de som syns i Inbox (avstängda typer i Inbox-inställningarna räknas inte).
 * `cursor` skickas med nästa gång. Den bygger på databasens tider, så en dator vars klocka går fel
 * varken missar eller upprepar notiser. Utan `since` (första gången) räknas bara det som kommer härefter.
 */
export async function getNewNotifications(since: string | null): Promise<NewNotifications> {
  const now = new Date().toISOString();
  // Markören används exakt som databasen gav den: kapas mikrosekunderna matchar samma notis en gång till
  if (!isSupabaseConfigured || !since || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(since)) return { items: [], cursor: now };
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { items: [], cursor: since };
  const [{ data }, off] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, type, title, body, created_at")
      .eq("user_id", auth.user.id)
      .is("read_at", null)
      .gt("created_at", since)
      .order("created_at", { ascending: true })
      .limit(10),
    getOff(),
  ]);
  const rows = (data ?? []) as { id: string; type: string; title: string; body: string | null; created_at: string }[];
  const cursor = rows.at(-1)?.created_at ?? since;
  if (off.includes("notifications")) return { items: [], cursor };
  const items = rows.filter((n) => !off.includes(`n:${n.type}`)).map(({ id, title, body }) => ({ id, title, body }));
  return { items, cursor };
}
