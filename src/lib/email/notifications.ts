import { after } from "next/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { postmarkConfigured, sendMail } from "./postmark";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SUBJECT: Record<string, string> = {
  assigned: "Nytt ärende till dig",
  comment: "Ny kommentar",
  mention: "Du blev nämnd",
  deadline: "Deadline idag",
  ai_task: "Nytt ärende från Claude",
  time_approval: "Tid att godkänna",
  absence_request: "Ny ansökan om ledighet",
  absence_decided: "Beslut om din ledighet",
  absence_cancelled: "Ledighet borttagen",
};

type Row = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  task_id: string | null;
  project_id: string | null;
  actor: { full_name: string | null; email: string | null } | null;
};

function linkFor(n: Row): string {
  const base = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  if (n.type === "time_approval" || n.type.startsWith("absence_")) return `${base}/tidrapportering`;
  if (n.task_id) return `${base}/braden?${n.project_id ? `projekt=${n.project_id}&` : ""}arende=${n.task_id}`;
  return `${base}/inbox`;
}

function render(n: Row) {
  const who = n.actor?.full_name ?? n.actor?.email ?? null;
  const headline = who && (n.type === "assigned" || n.type === "comment") ? `${who}: ${n.title.toLowerCase()}` : n.title;
  const url = linkFor(n);
  const what = n.body ?? "";
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111">
<p style="font-size:13px;color:#666;margin:0 0 8px">${esc(headline)}</p>
<p style="font-size:18px;font-weight:600;margin:0 0 20px">${esc(what)}</p>
<p><a href="${esc(url)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-size:14px">Öppna i Hilltop</a></p>
<p style="font-size:12px;color:#888;margin-top:32px">Du kan stänga av mejl under Profilinställningar → Notiser.</p></div>`;
  const text = `${headline}\n${what}\n\n${url}\n\nStäng av mejl under Profilinställningar → Notiser.`;
  return { subject: `${SUBJECT[n.type] ?? "Notis"}${what ? `: ${what}` : ""}`.slice(0, 150), html, text };
}

/**
 * Skickar mejl för notiser som inte mejlats än, till dem som har mejl påslaget.
 * Körs efter åtgärder i appen (kommentar, tilldelning) och av cron-routen som skyddsnät.
 */
export async function sendPendingNotificationEmails(): Promise<number> {
  if (!postmarkConfigured || !serviceConfigured) return 0;
  const db = createServiceClient();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data, error } = await db
    .from("notifications")
    .select("id, user_id, type, title, body, task_id, project_id, actor:profiles!notifications_actor_id_fkey(full_name, email)")
    .is("emailed_at", null)
    .gte("created_at", since)
    .order("created_at")
    .limit(100);
  if (error || !data?.length) return 0;
  const rows = data as unknown as Row[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const [{ data: profiles }, { data: settings }] = await Promise.all([
    db.from("profiles").select("id, email, active").in("id", ids),
    db.from("user_settings").select("user_id, email_enabled, email_notify").in("user_id", ids),
  ]);
  const email = new Map((profiles ?? []).map((p) => [p.id as string, p.active === false ? null : (p.email as string | null)]));
  const prefs = new Map((settings ?? []).map((s) => [s.user_id as string, s]));

  let sent = 0;
  for (const n of rows) {
    // Markera först, så samma notis aldrig mejlas två gånger vid samtidiga körningar
    const { data: claimed } = await db.from("notifications").update({ emailed_at: new Date().toISOString() }).eq("id", n.id).is("emailed_at", null).select("id");
    if (!claimed?.length) continue;
    const to = email.get(n.user_id);
    const p = prefs.get(n.user_id);
    const perType = (p?.email_notify as Record<string, boolean> | undefined)?.[n.type];
    if (!to || p?.email_enabled === false || perType === false) continue;
    if (await sendMail({ to, ...render(n) })) sent++;
  }
  return sent;
}

/** Skickar väntande notismejl efter att svaret gått iväg (ingen väntan för användaren). */
export function sendEmailsSoon(): void {
  if (!postmarkConfigured || !serviceConfigured) return;
  try {
    after(async () => {
      await sendPendingNotificationEmails().catch((e) => console.error("Notismejl:", e instanceof Error ? e.message : "okänt fel"));
    });
  } catch {
    // utanför en request – cron-routen tar det
  }
}
