"use server";

import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { dayRangeUtc, todayInTz } from "@/lib/timezone";
import { getCalendarEvents, getRecentMeetings } from "@/lib/google";
import { addDays, toISODate } from "@/lib/week";
import type { Task } from "@/lib/types";
import { getTimeZone } from "@/lib/timezone-server";
import { getT } from "@/lib/locale";
import { sendEmailsSoon } from "@/lib/email/notifications";
import { taskKey } from "@/lib/data/cards";

type Result = { error?: string };

const DEMO = "Demoläge – inget sparas.";

async function requireUser() {
  const supabase = await createClient();
  const data = await getAuth();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

function refresh() {
  revalidatePath("/veckoplan");
  revalidatePath("/tidrapportering");
  revalidatePath("/braden");
  revalidatePath("/kunder", "layout");
}

/** Timmar mellan två tidpunkter, avrundat till kvart. null om det inte går att räkna. */
function hoursBetween(start: string | null, end: string | null) {
  if (!start || !end) return null;
  const h = (new Date(end).getTime() - new Date(start).getTime()) / 3600000;
  if (!Number.isFinite(h) || h <= 0) return null;
  return Math.min(24, Math.max(0.25, Math.round(h * 4) / 4));
}

/** En Google-händelse som bockas av. Tiden kommer från kalendern. */
export type CalendarEventInput = {
  eventId: string;
  title: string;
  date: string; // YYYY-MM-DD, dagen den var planerad
  start_at: string | null;
  end_at: string | null;
};

/**
 * Bockar av (eller ur) något i veckoplanen.
 *  · Task: status blir klar. Har den tid i kalendern skapas en tidrapport.
 *  · Google-händelse: sparas som klar, och tiden rapporteras.
 * Tas bocken ur tas den automatiska tidrapporten bort (om den inte är låst).
 */
export async function setPlannerDone(
  item: { kind: "task"; taskId: string } | ({ kind: "event" } & CalendarEventInput),
  done: boolean,
  /** Vilken dag tiden ska rapporteras på. Utan värde: dagen posten låg på. */
  registerDate?: string,
): Promise<Result & { needsApproval?: boolean }> {
  const tr = await getT();
  if (registerDate && !/^\d{4}-\d{2}-\d{2}$/.test(registerDate)) return { error: tr("Ogiltigt datum.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };
  const { supabase, user } = await requireUser();

  let entry: { source_key: string; date: string; hours: number | null; description: string; task_id: string | null; project_id: string | null };

  if (item.kind === "task") {
    const { data: task } = await supabase
      .from("tasks")
      .select("id, title, scheduled_date, start_at, end_at, project_id")
      .eq("id", item.taskId)
      .maybeSingle();
    if (!task) return { error: tr("Hittade inte ärendet.") };

    // Ärenden i ett projekt flyttas till "Klart" (eller tillbaka till första "att göra"-kolumnen) på brädet
    let board_column_id: string | undefined;
    if (task.project_id) {
      const { data: cols } = await supabase
        .from("board_columns")
        .select("id, task_status, position, boards!inner(project_id)")
        .eq("boards.project_id", task.project_id)
        .order("position");
      const target = done ? cols?.find((c) => c.task_status === "done") : cols?.find((c) => c.task_status !== "done");
      board_column_id = target?.id;
    }

    const { data, error } = await supabase
      .from("tasks")
      .update({
        status: done ? "done" : "todo",
        completed_at: done ? new Date().toISOString() : null,
        ...(board_column_id && { board_column_id }),
      })
      .eq("id", task.id)
      .select("id");
    if (error || !data?.length) return { error: tr("Ärendet kunde inte uppdateras.") };
    // Statusbytet kan ge notiser (t.ex. kundens mejl när ett supportärende löses) – skicka direkt, som på brädet
    sendEmailsSoon();

    entry = {
      source_key: `task:${task.id}`,
      date: registerDate ?? task.scheduled_date ?? todayInTz(await getTimeZone()),
      hours: hoursBetween(task.start_at, task.end_at),
      description: task.title,
      task_id: task.id,
      project_id: task.project_id,
    };
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date)) return { error: tr("Ogiltigt datum.") };
    const { error } = done
      ? await supabase.from("calendar_event_done").upsert({ user_id: user.id, event_id: item.eventId })
      : await supabase.from("calendar_event_done").delete().eq("user_id", user.id).eq("event_id", item.eventId);
    if (error) return { error: tr("Händelsen kunde inte sparas.") };

    entry = {
      source_key: `gcal:${item.eventId}`,
      date: registerDate ?? item.date,
      hours: hoursBetween(item.start_at, item.end_at),
      description: item.title.slice(0, 500),
      task_id: null,
      project_id: null,
    };
  }

  // Redan godkänd tid för samma sak (t.ex. ett möte du godkänt på ett projekt) ska inte skrivas över
  const { data: existing } = await supabase
    .from("time_entries")
    .select("status")
    .eq("user_id", user.id)
    .eq("source_key", entry.source_key)
    .maybeSingle();
  const alreadyApproved = existing?.status === "approved";

  // Tidrapporten
  if (done && entry.hours && alreadyApproved) {
    // Inget att göra – tiden finns redan, med projekt
  } else if (done && entry.hours) {
    // Projekt med delprojekt: ett enda väljs automatiskt, flera = tiden väntar på att du väljer (som vid godkännande).
    // Debiterbart följer projektet, precis som när tid läggs in för hand.
    let subprojectId: string | null = null;
    let subChoiceNeeded = false;
    let billable = true;
    if (entry.project_id) {
      const [{ data: subs }, { data: project }] = await Promise.all([
        supabase.from("subprojects").select("id").eq("project_id", entry.project_id).eq("active", true),
        supabase.from("projects").select("billable").eq("id", entry.project_id).maybeSingle(),
      ]);
      const subIds = (subs ?? []).map((sp) => sp.id as string);
      if (subIds.length === 1) subprojectId = subIds[0];
      subChoiceNeeded = subIds.length > 1;
      billable = (project as { billable?: boolean } | null)?.billable !== false;
    }
    const { error } = await supabase.from("time_entries").upsert(
      {
        user_id: user.id,
        source_key: entry.source_key,
        date: entry.date,
        hours: entry.hours,
        description: entry.description,
        task_id: entry.task_id,
        project_id: entry.project_id,
        subproject_id: subprojectId,
        billable,
        // Tid måste alltid ha ett projekt (och delprojekt, om projektet har flera): annars väntar den på ditt godkännande
        status: entry.project_id && !subChoiceNeeded ? "approved" : "pending",
      },
      { onConflict: "user_id,source_key" },
    );
    if (error) {
      console.error("time_entries:", error.message);
      refresh();
      return { error: tr("Bocken sparades, men tiden kunde inte rapporteras.") };
    }
  } else if (!done && !(alreadyApproved && !entry.project_id)) {
    // Ett godkänt möte (som du själv har satt projekt på) tas inte bort bara för att bocken tas bort
    const { error } = await supabase.from("time_entries").delete().eq("user_id", user.id).eq("source_key", entry.source_key).eq("locked", false);
    if (error) {
      console.error("time_entries (delete):", error.message);
      refresh();
      return { error: tr("Bocken togs bort, men den rapporterade tiden ligger kvar. Ta bort den i Tidrapportering.") };
    }
  }

  refresh();
  return { needsApproval: done && !!entry.hours && !entry.project_id && !alreadyApproved };
}

/** Kollar dag och tider för något som läggs in i veckoplanen. */
function checkSlot(input: { date: string; start_at: string; end_at: string }): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return "Välj en dag.";
  if (!input.start_at || !input.end_at) return "Välj start- och sluttid.";
  if (new Date(input.end_at) <= new Date(input.start_at)) return "Sluttiden måste vara efter starttiden.";
  // Pågående kvart är ok, men inte tid som redan har passerat
  if (Date.parse(input.start_at) < Date.now() - 15 * 60_000) return "Tiden har redan passerat. Välj en senare tid.";
  return null;
}

/** Skapar ett ärende direkt i veckoplanen, tilldelat dig. */
export async function createPlannedTask(input: {
  title: string;
  projectId: string | null;
  date: string;
  start_at: string;
  end_at: string;
  /** Sak från att-göra-listan i Inbox som läggs in – tas bort från listan när ärendet är skapat */
  todoId?: string;
}): Promise<Result> {
  const tr = await getT();
  const title = input.title.trim();
  if (!title) return { error: tr("Skriv vad som ska göras.") };
  const invalid = checkSlot(input);
  if (invalid) return { error: tr(invalid) };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };

  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("tasks").insert({
    title,
    project_id: input.projectId,
    status: input.projectId ? "inbox" : "todo", // med projekt väljer databasen första kolumnen
    assignee_id: user.id,
    scheduled_date: input.date,
    start_at: input.start_at,
    end_at: input.end_at,
  });
  if (error) {
    console.error("createPlannedTask:", error.message);
    return { error: tr("Ärendet kunde inte sparas.") };
  }
  if (input.todoId && /^[0-9a-f-]{36}$/.test(input.todoId)) {
    const { error: todoError } = await supabase.from("inbox_todos").delete().eq("id", input.todoId);
    if (todoError) console.error("createPlannedTask (todo):", todoError.message);
    revalidatePath("/inbox");
    refresh();
    if (todoError) return { error: tr("Ärendet skapades, men snabbuppgiften ligger kvar i Inbox. Ta bort den där.") };
  }
  refresh();
  return {};
}

/** Något som redan finns och kan läggas in i veckoplanen. */
export type PlannableItem = {
  kind: "todo" | "task";
  id: string;
  title: string;
  /** t.ex. HIL-3 */
  key: string | null;
  project: string | null;
};

/** Dina snabbuppgifter och dina öppna ärenden – det man kan välja bland i veckoplanen. */
export async function getPlannable(): Promise<{ items: PlannableItem[]; error?: string }> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { items: [] };
  const { supabase, user } = await requireUser();
  const [todos, tasks] = await Promise.all([
    supabase.from("inbox_todos").select("id, title").eq("done", false).order("created_at", { ascending: true }),
    supabase
      .from("tasks")
      .select("id, title, number, jira_issue_key, projects(name, code)")
      .eq("assignee_id", user.id)
      .neq("status", "done")
      .eq("is_event", false)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  if (todos.error || tasks.error) return { items: [], error: tr("Kunde inte hämta dina ärenden.") };
  const items: PlannableItem[] = [
    ...(todos.data ?? []).map((t): PlannableItem => ({ kind: "todo", id: t.id, title: t.title, key: null, project: null })),
    ...(tasks.data ?? []).map((t): PlannableItem => {
      const project = t.projects as unknown as { name: string; code: string | null } | null;
      return {
        kind: "task",
        id: t.id,
        title: t.title,
        key: taskKey(t, project?.code),
        project: project?.name ?? null,
      };
    }),
  ];
  return { items };
}

/**
 * Lägger in något som redan finns på en dag och tid i veckoplanen.
 *  · Snabbuppgift: blir ett ärende utan projekt (med beskrivning och estimat) och tas bort från snabbuppgifterna.
 *  · Ärende: får dag och tid. Allt annat på ärendet lämnas orört.
 */
export async function scheduleExisting(input: {
  kind: "todo" | "task";
  id: string;
  date: string;
  start_at: string;
  end_at: string;
}): Promise<Result> {
  const tr = await getT();
  if (!/^[0-9a-f-]{36}$/.test(input.id)) return { error: tr("Ogiltig post.") };
  const invalid = checkSlot(input);
  if (invalid) return { error: tr(invalid) };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };

  const { supabase, user } = await requireUser();
  const slot = { scheduled_date: input.date, start_at: input.start_at, end_at: input.end_at };

  if (input.kind === "todo") {
    const { data: todo } = await supabase.from("inbox_todos").select("title, description, estimate_hours").eq("id", input.id).maybeSingle();
    if (!todo) return { error: tr("Hittade inte snabbuppgiften.") };
    const { error } = await supabase.from("tasks").insert({
      title: todo.title,
      description: todo.description,
      estimate_hours: todo.estimate_hours,
      project_id: null,
      status: "todo",
      assignee_id: user.id,
      ...slot,
    });
    if (error) {
      console.error("scheduleExisting(todo):", error.message);
      return { error: tr("Ärendet kunde inte sparas.") };
    }
    const { error: todoError } = await supabase.from("inbox_todos").delete().eq("id", input.id);
    revalidatePath("/mitt-arbete");
    if (todoError) {
      console.error("scheduleExisting(todo delete):", todoError.message);
      refresh();
      return { error: tr("Ärendet skapades, men snabbuppgiften ligger kvar. Ta bort den i Mitt arbete.") };
    }
  } else {
    const { data, error } = await supabase.from("tasks").update(slot).eq("id", input.id).eq("assignee_id", user.id).select("id");
    if (error || !data?.length) {
      if (error) console.error("scheduleExisting(task):", error.message);
      return { error: tr("Ärendet kunde inte planeras in.") };
    }
  }
  refresh();
  return {};
}

/** Ändrar bara sluttiden på ett inplanerat ärende – när man drar i kortets nederkant i veckoplanen. */
export async function resizePlannedTask(id: string, endAt: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO) };
  if (!/^[0-9a-f-]{36}$/.test(id) || Number.isNaN(Date.parse(endAt))) return { error: tr("Ogiltig post.") };

  const { supabase, user } = await requireUser();
  const { data: task } = await supabase.from("tasks").select("start_at").eq("id", id).eq("assignee_id", user.id).maybeSingle();
  if (!task?.start_at) return { error: tr("Ärendet kunde inte planeras in.") };
  const length = Date.parse(endAt) - Date.parse(task.start_at);
  if (length < 15 * 60_000 || length > 24 * 3_600_000) return { error: tr("Sluttiden måste vara efter starttiden.") };

  const { data, error } = await supabase.from("tasks").update({ end_at: new Date(endAt).toISOString() }).eq("id", id).eq("assignee_id", user.id).select("id");
  if (error || !data?.length) {
    if (error) console.error("resizePlannedTask:", error.message);
    return { error: tr("Ärendet kunde inte planeras in.") };
  }
  refresh();
  return {};
}

/** Tid som läggs in eller ändras för hand på Tidrapportering. */
export type TimeEntryInput = {
  date: string;
  projectId: string;
  taskId: string | null;
  /** Krävs om projektet har subprojekt */
  subprojectId?: string | null;
  hours: number;
  comment: string;
  /** Vilken sorts arbete tiden gäller, t.ex. backend eller kundmöte */
  workTypeId: string | null;
};

function checkTimeInput(input: TimeEntryInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return "Välj en dag.";
  if (!input.projectId) return "Välj ett projekt.";
  if (!Number.isFinite(input.hours) || input.hours <= 0 || input.hours > 24) return "Tiden ska vara mellan 0 och 24 timmar.";
  if (Math.abs(input.hours * 4 - Math.round(input.hours * 4)) > 1e-6) return "Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …";
  if (!input.taskId && !input.comment.trim()) return "Fyll i antingen ärende eller kommentar.";
  return null;
}

/** Kollar ärendet och räknar ut om tiden blir debiterbar (styrs av projektets inställning). */
/** `keepSubprojectId`: tidspostens nuvarande subprojekt – får stå kvar även om det tagits bort sedan dess. */
async function timeRow(supabase: Awaited<ReturnType<typeof createClient>>, input: TimeEntryInput, keepSubprojectId?: string | null) {
  const tr = await getT();
  const [{ data: project }, task, { data: subs }] = await Promise.all([
    supabase.from("projects").select("billable").eq("id", input.projectId).maybeSingle(),
    input.taskId ? supabase.from("tasks").select("project_id").eq("id", input.taskId).maybeSingle() : null,
    supabase.from("subprojects").select("id, active").eq("project_id", input.projectId),
  ]);
  if (!project) return { error: tr("Hittade inte projektet.") };
  if (task && (!task.data || task.data.project_id !== input.projectId)) return { error: tr("Ärendet hör inte till projektet.") };
  // Projekt med subprojekt: tiden måste läggas på ett av dem (för faktureringen)
  const subIds = (subs ?? []).filter((s) => s.active).map((s) => s.id as string);
  // Gammal tid på ett borttaget subprojekt: rättar du bara kommentaren ska tiden ligga kvar där
  const keep = !!keepSubprojectId && input.subprojectId === keepSubprojectId && (subs ?? []).some((s) => s.id === keepSubprojectId);
  if (!keep) {
    if (subIds.length && !input.subprojectId) return { error: tr("Välj vilket subprojekt tiden gäller.") };
    if (input.subprojectId && !subIds.includes(input.subprojectId)) return { error: tr("Subprojektet hör inte till projektet.") };
  }
  const projectBillable = (project as { billable?: boolean }).billable !== false;
  return {
    row: {
      date: input.date,
      project_id: input.projectId,
      task_id: input.taskId,
      work_type_id: input.workTypeId,
      // Alltid satt: byter du till ett projekt utan subprojekt ska det gamla inte ligga kvar
      subproject_id: keep ? keepSubprojectId : subIds.length > 0 ? (input.subprojectId ?? null) : null,
      hours: Math.round(input.hours * 4) / 4,
      description: input.comment.trim() || null,
      billable: projectBillable,
    },
  };
}

/** Lägger till tid för hand (även lördag och söndag). */
export async function createTimeEntry(input: TimeEntryInput): Promise<Result> {
  const tr = await getT();
  const invalid = checkTimeInput(input);
  if (invalid) return { error: tr(invalid) };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };

  const { supabase, user } = await requireUser();
  const res = await timeRow(supabase, input);
  if (!res.row) return { error: res.error };
  const { error } = await supabase.from("time_entries").insert({ user_id: user.id, ...res.row });
  if (error) {
    console.error("createTimeEntry:", error.message);
    return { error: tr("Tiden kunde inte sparas.") };
  }
  refresh();
  return {};
}

/** Ändrar en egen tidspost (inte om den är låst efter fakturering). */
export async function updateTimeEntry(id: string, input: TimeEntryInput): Promise<Result> {
  const tr = await getT();
  const invalid = checkTimeInput(input);
  if (invalid) return { error: tr(invalid) };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };

  const { supabase, user } = await requireUser();
  const { data: before } = await supabase.from("time_entries").select("subproject_id").eq("id", id).eq("user_id", user.id).maybeSingle();
  const res = await timeRow(supabase, input, before?.subproject_id);
  if (!res.row) return { error: res.error };
  const { data, error } = await supabase
    .from("time_entries")
    .update({ ...res.row, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("locked", false)
    .select("id");
  if (error) {
    console.error("updateTimeEntry:", error.message);
    return { error: tr("Ändringen kunde inte sparas.") };
  }
  if (!data?.length) return { error: tr("Tiden är låst (fakturerad) och kan inte ändras.") };
  refresh();
  return {};
}

/** Tar bort en egen tidspost (inte om den är låst efter fakturering). */
export async function deleteTimeEntry(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO) };
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.from("time_entries").delete().eq("id", id).eq("user_id", user.id).eq("locked", false).select("id");
  if (error) {
    console.error("deleteTimeEntry:", error.message);
    return { error: tr("Tiden kunde inte tas bort.") };
  }
  if (!data?.length) return { error: tr("Tiden är låst (fakturerad) och kan inte tas bort.") };
  refresh();
  return {};
}

/**
 * Godkänner ett tidsförslag – med ändrad tid och (valfritt) projekt/ärende. Saknar förslaget arbetstyp
 * får det `workTypeId` (din förvalda), så att typen syns på raden precis som när du lägger in tid själv.
 */
export async function approveTime(
  id: string,
  input: { hours: number; projectId?: string | null; taskId?: string | null; subprojectId?: string | null; workTypeId?: string | null },
): Promise<Result> {
  const tr = await getT();
  if (!Number.isFinite(input.hours) || input.hours <= 0 || input.hours > 24) return { error: tr("Fyll i tiden (mellan 0 och 24 timmar).") };
  // Hela kvartar – annars avrundades t.ex. 1,1 h tyst till 1 h och 0,1 h till 0 h (som databasen nekar)
  if (Math.abs(input.hours * 4 - Math.round(input.hours * 4)) > 1e-9) return { error: tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …") };
  if (!isSupabaseConfigured) return { error: tr(DEMO) };
  const { supabase, user } = await requireUser();
  // Varje tidspost måste höra till ett projekt innan den godkänns
  const { data: current } = await supabase.from("time_entries").select("project_id, subproject_id, work_type_id, task_id, description").eq("id", id).eq("user_id", user.id).maybeSingle();
  const projectId = input.projectId !== undefined ? input.projectId : (current?.project_id ?? null);
  if (!projectId) return { error: tr("Välj ett projekt innan du godkänner.") };
  // Projekt med subprojekt: tiden måste hamna på ett av dem (annars faktureras den med fel timpris)
  const [{ data: subs }, { data: project }] = await Promise.all([
    supabase.from("subprojects").select("id").eq("project_id", projectId).eq("active", true),
    supabase.from("projects").select("billable").eq("id", projectId).maybeSingle(),
  ]);
  if (!project) return { error: tr("Hittade inte projektet.") };
  // Ärendet måste höra till det valda projektet. Valt ärende i fel projekt nekas; ett ärende som bara låg kvar
  // på förslaget när projektet byttes släpps, och titeln blir kommentar så att det syns vad tiden gäller.
  const projectChanged = projectId !== (current?.project_id ?? null);
  let dropTask: { task_id: null; description?: string } | null = null;
  const taskId = input.taskId !== undefined ? input.taskId : projectChanged ? (current?.task_id ?? null) : null;
  if (taskId) {
    const { data: task, error: taskError } = await supabase.from("tasks").select("project_id, title").eq("id", taskId).maybeSingle();
    if (taskError) return { error: tr("Tiden kunde inte godkännas.") };
    // Egna ärenden utan kund får ligga kvar: tiden räknas på ärendet men hör till projektet
    if (!task || (task.project_id && task.project_id !== projectId)) {
      if (input.taskId) return { error: tr("Ärendet hör inte till projektet.") };
      dropTask = { task_id: null, ...(!current?.description && task && { description: String(task.title).slice(0, 500) }) };
    }
  }
  const subIds = (subs ?? []).map((sp) => sp.id as string);
  if (input.subprojectId && !subIds.includes(input.subprojectId)) return { error: tr("Subprojektet hör inte till projektet.") };
  // Annars: behåll det som redan står på förslaget, om det fortfarande gäller samma projekt
  const kept = current?.project_id === projectId && current?.subproject_id && subIds.includes(current.subproject_id) ? current.subproject_id : null;
  let subprojectId = input.subprojectId || kept;
  if (!subprojectId && subIds.length === 1) subprojectId = subIds[0];
  if (!subprojectId && subIds.length > 1) return { error: tr("Välj vilket projekt tiden gäller.") };
  const { data, error } = await supabase
    .from("time_entries")
    .update({
      hours: Math.round(input.hours * 4) / 4,
      status: "approved",
      // Debiterbar styrs av kunden, precis som när du lägger in tiden själv
      billable: (project as { billable?: boolean }).billable !== false,
      ...(input.projectId !== undefined && { project_id: input.projectId }),
      ...(input.taskId !== undefined && { task_id: input.taskId }),
      ...dropTask,
      subproject_id: subIds.length ? subprojectId : null,
      ...(!current?.work_type_id && input.workTypeId && { work_type_id: input.workTypeId }),
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("status", "pending")
    .select("id");
  if (error || !data?.length) return { error: tr("Tiden kunde inte godkännas.") };
  refresh();
  revalidatePath("/braden");
  return {};
}

/** Tackar nej till ett tidsförslag (det föreslås inte igen). */
export async function dismissTime(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO) };
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("time_entries")
    .update({ status: "dismissed", hours: 0 })
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("status", "pending")
    .select("id");
  if (error || !data?.length) return { error: tr("Förslaget kunde inte tas bort.") };
  refresh();
  return {};
}

/**
 * Händelserna i Google Kalender för en arbetsvecka (måndag–fredag i din tidszon). Hämtas av veckovyn i
 * webbläsaren, så att själva sidan kan förhämtas när man för musen över menyn och kalendern ändå är färsk.
 */
export async function loadWeekEvents(weekStartISO: string): Promise<Task[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekStartISO)) return [];
  const tz = await getTimeZone();
  const friday = toISODate(addDays(new Date(`${weekStartISO}T12:00`), 4));
  return getCalendarEvents(new Date(dayRangeUtc(weekStartISO, tz).from), new Date(dayRangeUtc(friday, tz).to)).catch(() => []);
}

/** När varje persons möten senast hämtades in (minne per serverinstans). */
const meetingsImportedAt = new Map<string, number>();
const MEETING_IMPORT_MS = 5 * 60_000;

/**
 * Kalendermöten (du + minst en till) de senaste 14 dagarna blir tidsförslag, en gång per möte. Google är långsamt och
 * tillfrågas högst var femte minut. Svarar om det kom något nytt.
 */
export async function importMeetings(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { supabase, user } = await requireUser();
  if (Date.now() - (meetingsImportedAt.get(user.id) ?? 0) < MEETING_IMPORT_MS) return false;
  meetingsImportedAt.set(user.id, Date.now());
  const now = new Date();
  const meetings = await getRecentMeetings(addDays(now, -14), now);
  if (!meetings.length) return false;
  const { data, error } = await supabase
    .from("time_entries")
    .upsert(
      meetings.map((m) => ({
        user_id: user.id,
        date: m.date,
        hours: m.hours,
        description: m.title,
        status: "pending",
        source_key: `gcal:${m.id}`, // samma nyckel som när du bockar av mötet i veckoplanen
      })),
      { onConflict: "user_id,source_key", ignoreDuplicates: true },
    )
    .select("id"); // bara de nya kommer tillbaka
  if (error) console.error("importMeetings:", error.message);
  return Boolean(data?.length);
}
