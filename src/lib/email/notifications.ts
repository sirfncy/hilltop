import { after } from "next/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { postmarkConfigured, sendMail } from "./postmark";
import { emailBadge, type EmailIcon } from "./badge";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SUBJECT: Record<string, string> = {
  assigned: "Nytt ärende till dig",
  comment: "Ny kommentar",
  mention: "Du blev nämnd",
  deadline: "Deadline idag",
  task_updated: "Ärendet uppdaterades",
  support_new: "Nytt supportärende",
  support_received: "Vi har tagit emot ditt ärende",
  support_started: "Vi har börjat på ditt ärende",
  support_resolved: "Ditt ärende är löst",
  support_sla: "Supportärende över tid",
  time_approval: "Tid att godkänna",
  absence_request: "Ny ansökan om ledighet",
  absence_decided: "Beslut om din ledighet",
  absence_cancelled: "Ledighet borttagen",
};

const ICON: Record<string, EmailIcon> = {
  assigned: "assigned",
  comment: "comment",
  mention: "mention",
  deadline: "deadline",
  task_updated: "assigned",
  support_new: "support-new",
  support_received: "support-received",
  support_started: "support-started",
  support_resolved: "support-resolved",
  support_sla: "support-sla",
  time_approval: "time-approval",
  absence_request: "absence-request",
  absence_decided: "absence-decided",
  absence_cancelled: "absence-cancelled",
};

/** Så många försök får ett mejl innan det hoppas över (t.ex. en adress som inte finns). */
const MAX_EMAIL_ATTEMPTS = 5;

type Row = {
  id: string;
  email_attempts: number;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  task_id: string | null;
  project_id: string | null;
  actor: { full_name: string | null; email: string | null } | null;
};

function appOrigin(): string {
  return (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
}

/** Extra rad i mejlen om supportärenden – kunden ska veta vad som händer härnäst. */
const SUPPORT_NOTE: Record<string, string> = {
  support_received: "Tack! Vi tittar på det och hör av oss. Du får ett nytt mejl när vi har börjat och när det är löst.",
  support_started: "Vi jobbar med ärendet nu. Du får ett mejl när det är löst – vill du lägga till något kan du skriva en kommentar i ärendet.",
  support_resolved: "Stämmer det inte? Skriv en kommentar i ärendet så tittar vi på det igen.",
  support_sla: "Ärendet borde ha påbörjats nu. Ta det härnäst eller be någon i teamet om hjälp.",
};
const SUPPORT_BUTTON: Record<string, string> = {
  support_received: "Följ ärendet",
  support_started: "Följ ärendet",
  support_resolved: "Se ärendet",
};

function linkFor(n: Row): string {
  const base = appOrigin();
  // Kundens mejl leder till supportfliken i projektet, med ärendet öppet
  if ((n.type === "support_received" || n.type === "support_started" || n.type === "support_resolved") && n.project_id && n.task_id) {
    return `${base}/kunder/${n.project_id}?flik=support&arende=${n.task_id}`;
  }
  if (n.type === "time_approval" || n.type.startsWith("absence_")) return `${base}/tidrapportering`;
  if (n.task_id) return `${base}/braden?${n.project_id ? `projekt=${n.project_id}&` : ""}arende=${n.task_id}`;
  return `${base}/inbox`;
}

// Färger från designtokens i globals.css (blå profil). Mejl kan inte använda CSS-variabler.
const C = { primary: "#385b76", canvas: "#e9f1f3", line: "#dfe9ec", ink: "#0a0a0a", ink2: "#4f4f4f", muted: "#7a7a7a" };

function render(n: Row) {
  const who = n.actor?.full_name ?? n.actor?.email ?? null;
  const headline =
    n.type === "comment" && who ? `${who} kommenterade`
    : n.type === "mention" && who ? `${who} nämnde dig`
    : n.title;
  const url = linkFor(n);
  const what = n.body ?? "";
  const by =
    n.type === "assigned" && who ? `Tilldelat av ${who}`
    : n.type === "support_new" && who ? `Från ${who}`
    : "";
  const note = SUPPORT_NOTE[n.type] ?? "";
  const button = SUPPORT_BUTTON[n.type] ?? "Öppna i Hilltop";
  const html = `<!doctype html><html lang="sv"><body style="margin:0;padding:0;background:#ffffff">
<div style="background:#ffffff;padding:32px 16px;font-family:'Bricolage Grotesque',system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto">
<p style="margin:0 0 16px;font-size:20px;font-weight:700;letter-spacing:-0.01em;color:${C.primary}">Hilltop</p>
<div style="background:#ffffff;border:1px solid ${C.line};border-radius:12px;padding:28px">
${emailBadge(ICON[n.type] ?? "comment")}
<p style="margin:0 0 6px;font-size:14px;color:${C.ink2}">${esc(headline)}</p>
<p style="margin:0 0 ${by || note ? "8px" : "24px"};font-size:20px;line-height:1.3;font-weight:600;color:${C.ink}">${esc(what)}</p>
${by ? `<p style="margin:0 0 ${note ? "12px" : "24px"};font-size:14px;color:${C.ink2}">${esc(by)}</p>` : ""}
${note ? `<p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:${C.ink2}">${esc(note)}</p>` : ""}
<a href="${esc(url)}" style="display:inline-block;background:${C.primary};color:#ffffff;padding:11px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600">${esc(button)}</a>
</div>
</div></div></body></html>`;
  const text = `${headline}\n${what}${by ? `\n${by}` : ""}${note ? `\n\n${note}` : ""}\n\n${url}`;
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
    .select("id, user_id, type, title, body, task_id, project_id, email_attempts, actor:profiles!notifications_actor_id_fkey(full_name, email)")
    .is("emailed_at", null)
    .gte("created_at", since)
    .lt("email_attempts", MAX_EMAIL_ATTEMPTS)
    // Nya mejl först, så att de som misslyckats inte blockerar kön
    .order("email_attempts")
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
    // Misslyckades utskicket: släpp markeringen så att nästa körning (inom 24 h) försöker igen
    else await db.from("notifications").update({ emailed_at: null, email_attempts: n.email_attempts + 1 }).eq("id", n.id);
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
