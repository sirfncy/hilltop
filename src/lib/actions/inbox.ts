"use server";

import { safeFetch } from "@/lib/safeFetch";
import { after } from "next/server";
import { autoEstimateTask } from "@/lib/aiEstimate";
import { getT } from "@/lib/locale";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { revalidatePath } from "next/cache";
import { getGoogleAccessToken } from "@/lib/google";
import { todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { claudeEnabled } from "@/lib/ai/claude";
import { draftTaskFromMail } from "@/lib/mailTask";

type Result = { error?: string };

/** Sparar vad som är bortvalt i Inbox. */
export async function saveInboxPrefs(off: string[]): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const clean = off.filter((k) => /^(notifications|invites|reminders|mail|birthdays|away|n:[a-z_]+)$/.test(k));
  const { error } = await supabase.from("user_settings").upsert({ user_id: auth.user.id, inbox_prefs: { off: clean } }, { onConflict: "user_id" });
  return error ? { error: tr("Valet kunde inte sparas.") } : {};
}

/** Svarar på en mötesinbjudan i din Google-kalender (organisatören får svaret). */
export async function respondToInvite(eventId: string, response: "accepted" | "tentative" | "declined"): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  if (!/^[\w-]+$/.test(eventId)) return { error: tr("Ogiltigt möte.") };
  const token = await getGoogleAccessToken();
  if (!token) return { error: tr("Koppla Google under Inställningar först.") };
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const got = await safeFetch(url, { headers, cache: "no-store" });
  if (!got.ok) return { error: tr("Mötet hittades inte.") };
  const event = (await got.json()) as { attendees?: { self?: boolean; responseStatus?: string }[] };
  const attendees = (event.attendees ?? []).map((a) => (a.self ? { ...a, responseStatus: response } : a));
  const res = await safeFetch(`${url}?sendUpdates=all`, { method: "PATCH", headers, body: JSON.stringify({ attendees }) });
  if (!res.ok) {
    console.error("respondToInvite:", res.status, await res.text());
    return { error: res.status === 403 ? tr("Koppla om Google under Inställningar för att få svara.") : tr("Svaret kunde inte skickas.") };
  }
  revalidatePath("/", "layout");
  return {};
}

/** Markerar ett kort i Inbox (mejl, inbjudan, påminnelse, födelsedag, ledighet) som sett – ikonen tonas ner och märket vid Inbox räknas om. */
export async function markInboxSeen(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  if (!/^(mail|invite|time|birthday|away)-[\w-]+$/.test(id)) return { error: tr("Ogiltig post.") };
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const { data, error: readError } = await supabase.from("user_settings").select("inbox_seen").maybeSingle();
  // Utan den gamla listan skulle allt du redan sett skrivas över
  if (readError) return { error: tr("Kunde inte spara.") };
  const current = Array.isArray(data?.inbox_seen) ? (data!.inbox_seen as string[]) : [];
  if (current.includes(id)) return {};
  // Inbox visar bara färska saker, så listan behöver bara minnas de senaste
  const next = [...current, id].slice(-300);
  const { error } = await supabase.from("user_settings").upsert({ user_id: auth.user.id, inbox_seen: next }, { onConflict: "user_id" });
  if (error) return { error: tr("Kunde inte spara.") };
  // Ingen omladdning av sidan: Inbox släcker kortet och pricken direkt i webbläsaren. En omladdning skulle
  // räkna om hela Inbox (med Gmail och Kalender) varje gång man för musen över ett kort.
  return {};
}

/** Döljer en sak i Inbox (mejl, inbjudan eller påminnelse) utan att den behöver läsas. */
export async function hideInboxItem(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  if (!/^(mail|invite|time|birthday|away)-[\w-]+$/.test(id)) return { error: tr("Ogiltig post.") };
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const { data, error: readError } = await supabase.from("user_settings").select("inbox_hidden").maybeSingle();
  if (readError) return { error: tr("Kunde inte dölja.") };
  const current = Array.isArray(data?.inbox_hidden) ? (data!.inbox_hidden as string[]) : [];
  // Mejlen i Inbox är högst en vecka gamla, så listan behöver bara minnas de senaste
  const next = [...current.filter((x) => x !== id), id].slice(-300);
  const { error } = await supabase.from("user_settings").upsert({ user_id: auth.user.id, inbox_hidden: next }, { onConflict: "user_id" });
  if (error) return { error: tr("Kunde inte dölja.") };
  revalidatePath("/", "layout"); // uppdaterar märket vid Inbox
  return {};
}

type GPart = { mimeType?: string; body?: { data?: string }; parts?: GPart[] };

const decode = (data?: string) => (data ? Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : "");

function findPart(part: GPart | undefined, mime: string): string {
  if (!part) return "";
  if (part.mimeType === mime && part.body?.data) return decode(part.body.data);
  for (const p of part.parts ?? []) {
    const hit = findPart(p, mime);
    if (hit) return hit;
  }
  return "";
}

function htmlToText(html: string) {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/** Hämtar mejlets text (ren text, annars HTML omvandlad) så att den kan sparas i ärendet. */
async function mailText(token: string, messageId: string) {
  const res = await safeFetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const m = (await res.json()) as { snippet?: string; internalDate?: string; payload?: GPart & { headers?: { name: string; value: string }[] } };
  const h = (name: string) => m.payload?.headers?.find((x) => x.name.toLowerCase() === name)?.value ?? "";
  const body = (findPart(m.payload, "text/plain") || htmlToText(findPart(m.payload, "text/html")) || m.snippet || "")
    .replace(/\r/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 20000);
  return { from: h("from"), subject: h("subject"), date: h("date"), body };
}

export type MailTaskInput = {
  messageId: string;
  title: string;
  /** Krävs när ett ärende skapas; valfritt när mejlet bara läggs i veckoplanen */
  projectId: string | null;
  assigneeId: string | null;
  /** Läggs i veckoplanen om det är ifyllt */
  plan?: { date: string; start_at: string; end_at: string };
};

/** Skapar ett ärende av ett mejl. Mejlets text och avsändare sparas i ärendet så alla kan läsa dem. */
export async function createTaskFromMail(input: MailTaskInput): Promise<Result & { taskId?: string }> {
  const tr = await getT();
  const title = input.title.trim();
  if (!title) return { error: tr("Skriv en rubrik.") };
  if (!input.plan && !input.projectId) return { error: tr("Välj ett projekt.") };
  if (!/^[\w-]+$/.test(input.messageId)) return { error: tr("Ogiltigt mejl.") };
  if (input.plan) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.plan.date)) return { error: tr("Välj en dag.") };
    if (new Date(input.plan.end_at) <= new Date(input.plan.start_at)) return { error: tr("Sluttiden måste vara efter starttiden.") };
  }
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };

  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const token = await getGoogleAccessToken();
  if (!token) return { error: tr("Koppla Google under Inställningar först.") };
  const mail = await mailText(token, input.messageId);
  if (!mail) return { error: tr("Mejlet kunde inte hämtas från Gmail.") };

  const description = [
    `Från: ${mail.from}`,
    `Ämne: ${mail.subject}`,
    mail.date && `Mottaget: ${mail.date}`,
    `Mejlet i Gmail (fungerar bara för mottagaren): https://mail.google.com/mail/u/0/#inbox/${input.messageId}`,
    "––––––––",
    mail.body,
  ]
    .filter(Boolean)
    .join("\n\n");

  const assignee = input.assigneeId ?? auth.user.id;
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      title,
      description,
      project_id: input.projectId,
      status: input.projectId && !input.plan ? "inbox" : "todo",
      source: "gmail",
      external_id: input.messageId,
      assignee_id: input.plan ? auth.user.id : assignee,
      ...(input.plan && { scheduled_date: input.plan.date, start_at: input.plan.start_at, end_at: input.plan.end_at }),
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("createTaskFromMail:", error?.message);
    return { error: tr("Ärendet kunde inte sparas.") };
  }
  const hidden = await hideInboxItem(`mail-${input.messageId}`);
  if (hidden.error) console.error("hideInboxItem:", hidden.error);
  revalidatePath("/braden");
  revalidatePath("/veckoplan");
  if (input.projectId) revalidatePath(`/kunder/${input.projectId}`);
  return { taskId: data.id };
}

export type AutoMailTask = Result & {
  /** true = Claude är avstängt eller svarade inte – öppna formuläret i stället */
  manual?: boolean;
  taskId?: string;
  key?: string | null;
  projectId?: string;
  projectName?: string;
};

/**
 * Claude gör mejlet till ett färdigt ärende: skriver rubrik och beskrivning och väljer projekt, epic,
 * ansvarig och prioritet. Mejlets originaltext sparas under beskrivningen. Allt hämtas och sparas med
 * din egen inloggning, så Claude kan bara välja projekt och personer som du ser.
 */
export async function autoTaskFromMail(messageId: string): Promise<AutoMailTask> {
  const tr = await getT();
  if (!/^[\w-]+$/.test(messageId)) return { error: tr("Ogiltigt mejl.") };
  if (!(await claudeEnabled())) return { manual: true };
  // Demoläge: inget sparas, men flödet syns som på riktigt
  if (!isSupabaseConfigured) return { taskId: "webb-2", key: "WEB-2", projectId: "webb", projectName: "Kund AB" };

  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const token = await getGoogleAccessToken();
  if (!token) return { error: tr("Koppla Google under Inställningar först.") };
  const mail = await mailText(token, messageId);
  if (!mail) return { error: tr("Mejlet kunde inte hämtas från Gmail.") };

  const draft = await draftTaskFromMail(supabase, mail).catch(() => null);
  if (!draft) return { manual: true };

  const description = [
    draft.description,
    "––––––––",
    `Från: ${mail.from}`,
    `Ämne: ${mail.subject}`,
    mail.date && `Mottaget: ${mail.date}`,
    `Mejlet i Gmail (fungerar bara för mottagaren): https://mail.google.com/mail/u/0/#inbox/${messageId}`,
    mail.body,
  ]
    .filter(Boolean)
    .join("\n\n");

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      title: draft.title,
      description,
      project_id: draft.projectId,
      epic_id: draft.epicId,
      priority: draft.priority,
      status: "inbox",
      source: "gmail",
      external_id: messageId,
      assignee_id: draft.assigneeId ?? auth.user.id,
      ai_generated: true,
    })
    .select("id, number, projects(name, code)")
    .single();
  if (error || !data) {
    console.error("autoTaskFromMail:", error?.message);
    return { manual: true };
  }
  after(() => autoEstimateTask(data.id));
  const hidden = await hideInboxItem(`mail-${messageId}`);
  if (hidden.error) console.error("hideInboxItem:", hidden.error);
  revalidatePath("/braden");
  revalidatePath(`/kunder/${draft.projectId}`);
  const project = data.projects as unknown as { name: string; code: string | null } | null;
  return {
    taskId: data.id,
    key: project?.code && data.number ? `${project.code}-${data.number}` : null,
    projectId: draft.projectId,
    projectName: project?.name ?? "",
  };
}

const TODO_ID = /^[0-9a-f-]{36}$/;

/** Lägger till något att göra i din lista överst i Inbox. */
export async function addInboxTodo(title: string, extra?: { description?: string | null; estimate_hours?: number | null }): Promise<Result & { id?: string }> {
  const tr = await getT();
  const clean = title.trim().slice(0, 300);
  if (!clean) return { error: tr("Skriv vad som ska göras.") };
  const est = extra?.estimate_hours;
  if (est != null && (!Number.isFinite(est) || est < 0 || est > 1000)) return { error: tr("Estimatet ska vara mellan 0 och 1000 timmar.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const supabase = await createClient();
  const { data, error } = await supabase.from("inbox_todos").insert({ title: clean, description: extra?.description?.trim() || null, estimate_hours: extra?.estimate_hours ?? null }).select("id").single();
  if (error || !data) return { error: tr("Kunde inte spara.") };
  // Ingen omladdning av sidan: listan i webbläsaren har redan lagt till raden
  return { id: data.id };
}

/** Bockar av eller återställer något i listan. */
export async function setInboxTodoDone(id: string, done: boolean): Promise<Result> {
  const tr = await getT();
  if (!TODO_ID.test(id)) return { error: tr("Ogiltig post.") };
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inbox_todos")
    .update({ done, done_at: done ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id, user_id, title, estimate_hours");
  if (error || !data?.length) return { error: tr("Kunde inte spara.") };

  // Klar snabbuppgift = förslag i tidrapporten (väntar på att du väljer projekt och godkänner), som avbockade möten.
  // Bocken tillbaka tar bort förslaget, så länge det inte redan är godkänt.
  const todo = data[0] as { id: string; user_id: string; title: string; estimate_hours: number | null };
  const sourceKey = `todo:${todo.id}`;
  if (done) {
    const { error: timeError } = await supabase.from("time_entries").upsert(
      {
        user_id: todo.user_id,
        source_key: sourceKey,
        date: todayInTz(await getTimeZone()),
        // Estimatet om det finns (i kvartar, högst en dag), annars en halvtimme – du ändrar när du godkänner
        hours: Number(todo.estimate_hours) > 0 ? Math.min(24, Math.max(0.25, Math.round(Number(todo.estimate_hours) * 4) / 4)) : 0.5,
        description: todo.title.slice(0, 500),
        task_id: null,
        project_id: null,
        status: "pending",
      },
      { onConflict: "user_id,source_key", ignoreDuplicates: true },
    );
    if (timeError) console.error("setInboxTodoDone (tid):", timeError.message);
  } else {
    await supabase.from("time_entries").delete().eq("user_id", todo.user_id).eq("source_key", sourceKey).eq("status", "pending").eq("locked", false);
  }
  // Ingen omladdning av Mitt arbete: listan i webbläsaren har redan bockat av raden
  revalidatePath("/tidrapportering");
  return {};
}

/** Flyttar en snabbuppgift i listan: position är ett tal mellan de nya grannarnas (lägst hamnar först). */
export async function moveInboxTodo(id: string, position: number): Promise<Result> {
  const tr = await getT();
  if (!TODO_ID.test(id) || !Number.isFinite(position)) return { error: tr("Ogiltig post.") };
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { data, error } = await supabase.from("inbox_todos").update({ position }).eq("id", id).select("id");
  if (error || !data?.length) return { error: tr("Kunde inte spara.") };
  // Ingen omladdning av sidan: listan i webbläsaren har redan flyttat raden
  return {};
}

export async function deleteInboxTodo(id: string): Promise<Result> {
  const tr = await getT();
  if (!TODO_ID.test(id)) return { error: tr("Ogiltig post.") };
  if (!isSupabaseConfigured) return {};
  const supabase = await createClient();
  const { data, error } = await supabase.from("inbox_todos").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: tr("Kunde inte ta bort.") };
  // Ingen omladdning av sidan: listan i webbläsaren har redan tagit bort raden
  return {};
}

/** Planerar en sak: gör den till ett ärende i ett projekt (i projektets inkorg) och tar bort den från listan. */
export async function planInboxTodo(id: string, projectId: string): Promise<Result> {
  const tr = await getT();
  if (!TODO_ID.test(id) || !TODO_ID.test(projectId)) return { error: tr("Ogiltig post.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – inget sparas.") };
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return { error: tr("Inte inloggad.") };
  const { data: todo } = await supabase.from("inbox_todos").select("title, description, estimate_hours").eq("id", id).maybeSingle();
  if (!todo) return { error: tr("Hittade inte saken.") };
  const { data: created, error } = await supabase.from("tasks").insert({ title: todo.title, description: todo.description, estimate_hours: todo.estimate_hours, project_id: projectId, status: "inbox", assignee_id: auth.user.id }).select("id").single();
  if (error) return { error: tr("Ärendet kunde inte skapas.") };
  if (todo.estimate_hours == null) after(() => autoEstimateTask(created.id));
  const { error: todoError } = await supabase.from("inbox_todos").delete().eq("id", id);
  if (todoError) {
    console.error("planInboxTodo (delete):", todoError.message);
    revalidatePath("/inbox");
    return { error: tr("Ärendet skapades, men saken ligger kvar i listan. Ta bort den där.") };
  }
  revalidatePath("/braden");
  revalidatePath(`/kunder/${projectId}`);
  revalidatePath("/mitt-arbete");
  return {};
}
