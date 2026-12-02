"use server";

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type NotificationType = "assigned" | "mention" | "deadline" | "ai_task" | "time_approval";

export type AppNotification = {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  task_id: string | null;
  project_id: string | null;
  actor_name: string | null;
  created_at: string;
  read: boolean;
};

/**
 * Dina senaste notiser. Skapar samtidigt dagens deadline-notiser
 * (ärenden tilldelade dig med deadline idag) – därför behövs ingen schemalagd körning.
 */
export async function getNotifications(): Promise<{ items: AppNotification[]; unread: number }> {
  if (!isSupabaseConfigured) return { items: [], unread: 0 };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { items: [], unread: 0 };
  await supabase.rpc("ensure_deadline_notifications");
  const { data, error } = await supabase
    .from("notifications")
    .select("id, type, title, body, task_id, project_id, created_at, read_at, actor:profiles!notifications_actor_id_fkey(full_name, email)")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) {
    console.error("getNotifications:", error.message);
    return { items: [], unread: 0 };
  }
  const items = data.map((n) => {
    const a = n.actor as unknown as { full_name: string | null; email: string | null } | null;
    return {
      id: n.id,
      type: n.type as NotificationType,
      title: n.title,
      body: n.body,
      task_id: n.task_id,
      project_id: n.project_id,
      actor_name: a ? (a.full_name ?? a.email) : null,
      created_at: n.created_at,
      read: Boolean(n.read_at),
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
}
