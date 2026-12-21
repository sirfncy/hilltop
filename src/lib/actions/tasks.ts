"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { subprojectMoney } from "@/lib/data/money";
import { getBoardView } from "@/lib/data/projects";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { EPIC_COLOR_KEYS, type EpicColor } from "@/lib/epicColors";
import type { ActiveTimer, ChecklistItem, Comment, Epic, Priority, StatusColumn, Subproject, Task, TaskDetail, TaskDocument, TaskEvent, TaskRead, TaskRef } from "@/lib/types";
import { sendEmailsSoon } from "@/lib/email/notifications";
import { dateInTz, todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { getWorkTypes } from "@/lib/data/time";
import { getCurrentProfile } from "@/lib/auth";
import { WORK_ROLE_DEFAULT_TYPE } from "@/lib/workTypes";
import { supportInfoFromRow } from "@/lib/support";
import type { WorkRole } from "@/lib/types";

type Result = { error?: string };

const BUCKET = "attachments";
const LINK_SECONDS = 60 * 60; // nedladdningslänkar gäller en timme

async function requireUser() {
  const supabase = await createClient();
  const data = await getAuth();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

function refresh() {
  revalidatePath("/braden");
  revalidatePath("/kunder", "layout");
}

export type TaskPatch = {
  title?: string;
  description?: string | null;
  assignee_id?: string | null;
  estimate_hours?: number | null;
  epic_id?: string | null;
  priority?: Priority;
  due_date?: string | null;
  figma_url?: string | null;
};

const PRIORITIES: Priority[] = ["low", "medium", "high"];
const FIGMA = /^https:\/\/(www\.)?figma\.com\//;

type RefRow = { id: string; number: number | null; title: string; status: Task["status"]; assignee_id?: string | null; estimate_hours?: number | null; projects?: unknown };
const toRef = (t: RefRow): TaskRef => {
  const code = (t.projects as { code: string | null } | null)?.code;
  return {
    id: t.id,
    key: code && t.number ? `${code}-${t.number}` : null,
    title: t.title,
    status: t.status,
    assignee_id: t.assignee_id ?? null,
    estimate_hours: t.estimate_hours ?? null,
  };
};
const REF = "id, number, title, status, assignee_id, estimate_hours, projects(code)";

/** Bara fälten som får ändras den här vägen – status, kolumn, sprint m.m. har egna funktioner med egna kontroller. */
const PATCH_FIELDS = ["title", "description", "assignee_id", "priority", "due_date", "epic_id", "estimate_hours", "figma_url"] as const;
function onlyPatchFields(patch: TaskPatch): TaskPatch {
  const clean: Record<string, unknown> = {};
  for (const key of PATCH_FIELDS) if (patch[key] !== undefined) clean[key] = patch[key];
  return clean as TaskPatch;
}

/** Ändrar fält på en task. Vem som får ändra styrs av RLS i databasen. */
export async function updateTask(taskId: string, patch: TaskPatch): Promise<Result> {
  const tr = await getT();
  if (patch.title !== undefined && !patch.title.trim()) return { error: tr("Titeln kan inte vara tom.") };
  if (patch.estimate_hours != null && (!Number.isFinite(patch.estimate_hours) || patch.estimate_hours < 0 || patch.estimate_hours > 1000)) {
    return { error: tr("Estimatet ska vara mellan 0 och 1000 timmar.") };
  }
  if (patch.priority !== undefined && !PRIORITIES.includes(patch.priority)) return { error: tr("Okänd prioritet.") };
  if (patch.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(patch.due_date)) return { error: tr("Välj ett datum.") };
  if (patch.figma_url !== undefined) {
    patch.figma_url = patch.figma_url?.trim() || null;
    if (patch.figma_url && !FIGMA.test(patch.figma_url)) return { error: tr("Klistra in en länk som börjar med https://www.figma.com/") };
  }
  if (!isSupabaseConfigured) return {}; // demoläge: inget sparas

  const { supabase, user } = await requireUser();
  // Kunder kan bara tilldela personer som är med i ärendets projekt
  if (patch.assignee_id) {
    const { data: me } = await supabase.from("profiles").select("user_type").eq("id", user.id).maybeSingle();
    if (me?.user_type === "kund") {
      const { data: task } = await supabase.from("tasks").select("project_id").eq("id", taskId).maybeSingle();
      const { data: member } = task?.project_id
        ? await supabase.from("project_members").select("user_id").eq("project_id", task.project_id).eq("user_id", patch.assignee_id).maybeSingle()
        : { data: null };
      if (!member) return { error: tr("Personen är inte med i projektet.") };
    }
  }
  const { data, error } = await supabase
    .from("tasks")
    .update({ ...onlyPatchFields(patch), ...(patch.title !== undefined && { title: patch.title.trim() }) })
    .eq("id", taskId)
    .select("id");

  if (error) {
    return { error: error.message.includes("Epicen") ? tr("Epicen hör till ett annat projekt.") : tr("Ändringen kunde inte sparas.") };
  }
  if (!data?.length) return { error: tr("Du har inte behörighet att ändra den här tasken.") };
  if (patch.assignee_id !== undefined) sendEmailsSoon();
  refresh();
  return {};
}

/**
 * All info om en task, med kommentarer och bilagor. null i demoläge eller om den inte finns.
 * markSeen: markera samtidigt att du har sett ärendet (ett anrop i stället för två).
 */
/**
 * Snabbregistrerar tid direkt på ärendekortet: idag, på ärendets projekt, med din förvalda
 * arbetstyp. Har projektet delprojekt måste `subprojectId` anges (panelen frågar efter det).
 */
export async function quickLogTime(taskId: string, hours: number, subprojectId?: string | null, date?: string): Promise<Result> {
  const tr = await getT();
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return { error: tr("Tiden ska vara mellan 0 och 24 timmar.") };
  if (Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-6) return { error: tr("Tid registreras i kvartar: 0:15, 0:30, 0:45, 1:00 …") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – tid sparas inte.") };

  const { supabase, user } = await requireUser();
  const [{ data: task }, profile] = await Promise.all([
    supabase.from("tasks").select("project_id, projects(billable)").eq("id", taskId).maybeSingle(),
    getCurrentProfile(),
  ]);
  if (!task?.project_id) return { error: tr("Hittade inte ärendets projekt.") };

  const { data: subs } = await supabase.from("subprojects").select("id").eq("project_id", task.project_id).eq("active", true);
  if ((subs?.length ?? 0) > 1 && !subprojectId) return { error: tr("Välj vilket projekt tiden gäller.") };
  if (subprojectId && !subs?.some((s) => s.id === subprojectId)) return { error: tr("Ogiltigt projekt.") };
  if (!subprojectId && subs?.length === 1) subprojectId = subs[0].id;

  const workTypes = await getWorkTypes();
  const workRole = profile?.work_role as WorkRole | null | undefined;
  const workTypeId = workRole && WORK_ROLE_DEFAULT_TYPE[workRole] ? (workTypes.find((w) => w.key === WORK_ROLE_DEFAULT_TYPE[workRole])?.id ?? null) : null;
  const billable = (task.projects as { billable?: boolean } | null)?.billable !== false;

  const { error } = await supabase.from("time_entries").insert({
    user_id: user.id,
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayInTz(await getTimeZone()),
    project_id: task.project_id,
    subproject_id: subprojectId ?? null,
    task_id: taskId,
    work_type_id: workTypeId,
    hours: Math.round(hours * 4) / 4,
    billable,
  });
  if (error) {
    console.error("quickLogTime:", error.message);
    return { error: tr("Tiden kunde inte sparas.") };
  }
  revalidatePath("/tidrapportering");
  refresh();
  return {};
}

/** Pausar (sparar ner) alla andra ärenden där du har klockan igång – bara en kan tickas åt gången. */
async function pauseOtherRunningTimers(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, exceptTaskId: string) {
  const { data: running } = await supabase
    .from("task_timers")
    .select("id, started_at, accumulated_seconds")
    .eq("user_id", userId)
    .eq("status", "running")
    .neq("task_id", exceptTaskId);
  for (const row of running ?? []) {
    const elapsed = row.started_at ? Math.max(0, (Date.now() - new Date(row.started_at).getTime()) / 1000) : 0;
    await supabase
      .from("task_timers")
      .update({ status: "paused", started_at: null, accumulated_seconds: row.accumulated_seconds + Math.round(elapsed) })
      .eq("id", row.id);
  }
}

/** Startar klockan på ett ärende (eller återupptar den efter en paus). Pausar ev. annan ärendes klocka. */
export async function startTaskTimer(taskId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – klockan sparas inte.") };
  const { supabase, user } = await requireUser();
  await pauseOtherRunningTimers(supabase, user.id, taskId);
  const { data: existing } = await supabase.from("task_timers").select("accumulated_seconds, status").eq("user_id", user.id).eq("task_id", taskId).maybeSingle();
  // Går den redan (t.ex. startad i en annan flik)? Rör den inte – annars försvinner tiden som gått.
  if (existing?.status === "running") {
    refresh();
    return {};
  }
  const { error } = await supabase
    .from("task_timers")
    .upsert(
      { user_id: user.id, task_id: taskId, started_at: new Date().toISOString(), accumulated_seconds: existing?.accumulated_seconds ?? 0, status: "running" },
      { onConflict: "user_id,task_id" },
    );
  if (error) {
    console.error("startTaskTimer:", error.message);
    return { error: tr("Klockan kunde inte startas.") };
  }
  revalidatePath("/tidrapportering");
  refresh();
  return {};
}

/** Pausar klockan – tiden som gått sparas, men loggas inte som tid förrän du trycker klart. */
export async function pauseTaskTimer(taskId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase, user } = await requireUser();
  const { data: row } = await supabase.from("task_timers").select("started_at, accumulated_seconds").eq("user_id", user.id).eq("task_id", taskId).maybeSingle();
  if (!row?.started_at) return {};
  const elapsed = Math.max(0, (Date.now() - new Date(row.started_at).getTime()) / 1000);
  const { error } = await supabase
    .from("task_timers")
    .update({ status: "paused", started_at: null, accumulated_seconds: row.accumulated_seconds + Math.round(elapsed) })
    .eq("user_id", user.id)
    .eq("task_id", taskId);
  if (error) return { error: tr("Klockan kunde inte pausas.") };
  revalidatePath("/tidrapportering");
  return {};
}

/** Tar bort klockan utan att logga någon tid. */
export async function discardTaskTimer(taskId: string): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  const { supabase, user } = await requireUser();
  await supabase.from("task_timers").delete().eq("user_id", user.id).eq("task_id", taskId);
  revalidatePath("/tidrapportering");
  return {};
}

/**
 * Stoppar klockan och loggar tiden som gått (avrundat till närmaste kvart) på ärendets projekt.
 * Har projektet delprojekt måste `subprojectId` anges – precis som quickLogTime.
 */
export async function stopTaskTimer(taskId: string, subprojectId?: string | null): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – tid sparas inte.") };
  const { supabase, user } = await requireUser();
  const { data: row } = await supabase.from("task_timers").select("started_at, accumulated_seconds").eq("user_id", user.id).eq("task_id", taskId).maybeSingle();
  if (!row) return { error: tr("Klockan är inte igång.") };
  const running = row.started_at ? Math.max(0, (Date.now() - new Date(row.started_at).getTime()) / 1000) : 0;
  const totalSeconds = row.accumulated_seconds + running;
  // Tid sparas i kvartar: närmaste kvart, men minst en kvart så fort klockan gått i en minut
  const hours = totalSeconds < 60 ? 0 : Math.max(0.25, Math.round((totalSeconds / 3600) * 4) / 4);
  // Bortglömd klocka (över ett dygn): logga inte allt på idag – låt användaren föra in tiden själv
  if (hours > 24) return { error: tr("Klockan har gått i över 24 timmar. Lägg in tiden för hand och ta sedan bort klockan.") };
  if (hours <= 0) {
    await supabase.from("task_timers").delete().eq("user_id", user.id).eq("task_id", taskId);
    return { error: tr("Mindre än en minut har gått – ingen tid loggades.") };
  }
  // Gick klockan över midnatt hamnar tiden på dagen den startades (då det mesta av arbetet gjordes)
  const startedDay = row.started_at ? dateInTz(new Date(row.started_at), await getTimeZone()) : undefined;
  const res = await quickLogTime(taskId, hours, subprojectId, startedDay);
  if (res.error) return res;
  const { error: clearError } = await supabase.from("task_timers").delete().eq("user_id", user.id).eq("task_id", taskId);
  if (clearError) console.error("stopTaskTimer:", clearError.message);
  revalidatePath("/tidrapportering");
  return {};
}

/** Dina pågående och pausade klockor, med ärendets namn – för listan i Tidrapportering. */
export async function getMyTimers(): Promise<ActiveTimer[]> {
  if (!isSupabaseConfigured) return [];
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("task_timers")
    .select("task_id, started_at, accumulated_seconds, status, tasks(number, title, project_id, projects(code))")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("getMyTimers:", error.message);
    return [];
  }
  return data.map((r) => {
    const t = r.tasks as unknown as { number: number | null; title: string; project_id: string | null; projects: { code: string | null } | null } | null;
    return {
      task_id: r.task_id,
      task_key: t?.projects?.code && t?.number ? `${t.projects.code}-${t.number}` : null,
      task_title: t?.title ?? "",
      project_id: t?.project_id ?? null,
      status: r.status as "running" | "paused",
      started_at: r.started_at,
      accumulated_seconds: r.accumulated_seconds,
    };
  });
}

export async function getTaskDetail(taskId: string, { markSeen = false }: { markSeen?: boolean } = {}): Promise<TaskDetail | null> {
  if (!isSupabaseConfigured) return null;
  const { supabase, user } = await requireUser();

  const { data: task } = await supabase
    .from("tasks")
    .select(
      "id, number, title, description, status, board_column_id, release_id, estimate_hours, due_date, assignee_id, assigned_at, epic_id, project_id, sprint_id, created_at, jira_issue_key, priority, figma_url, ai_generated, source, parent_id, is_support, support_type, support_url, sla_due_at, first_response_at, started_at, resolved_at, created_by, projects(name, code), assigner:profiles!tasks_assigned_by_fkey(full_name, email), reporter:profiles!tasks_created_by_fkey(full_name, email, avatar_url, user_type)",
    )
    .eq("id", taskId)
    .maybeSingle();
  if (!task) return null;
  // Registrerad tid – behövs när ärendet öppnas utanför en lista (deluppgift, länkat ärende)
  const timeTotal = supabase.rpc("task_time_totals", { task_ids: [taskId] });
  const viewerIsCustomer = (await getCurrentProfile())?.user_type === "kund";

  // Kommentarer, läsningar och statuskolumner hämtas samtidigt – och "sedd" sparas
  const [
    { data: comments },
    { data: readRows },
    { data: columnRows },
    ,
    { data: subRows },
    { data: checkRows },
    { data: linkA },
    { data: linkB },
    { data: parentRow },
    { data: docRows },
    { data: activeSprint },
    { data: subprojectRows },
    { data: timerRow },
    { data: lastEntry },
    { data: eventRows },
    { data: watcherRows },
    { data: releaseRows },
    { data: gitRows },
  ] = await Promise.all([
    supabase
      .from("task_comments")
      .select(
        "id, body, created_at, author_id, profiles!task_comments_author_id_fkey(full_name), comment_attachments(id, path, name, size, mime_type), comment_reactions(user_id, emoji, profiles(full_name))",
      )
      .eq("task_id", taskId)
      .order("created_at", { ascending: true }),
    supabase
      .from("task_reads")
      .select("user_id, seen_at, profiles!task_reads_user_id_fkey(full_name, email)")
      .eq("task_id", taskId)
      .neq("user_id", user.id)
      .order("seen_at", { ascending: false }),
    task.project_id
      ? supabase
          .from("board_columns")
          .select("id, name, position, task_status, boards!inner(project_id)")
          .eq("boards.project_id", task.project_id)
          .order("position", { ascending: true })
      : Promise.resolve({ data: [] }),
    markSeen ? markTaskSeen(taskId) : Promise.resolve(),
    supabase.from("tasks").select(REF).eq("parent_id", taskId).order("created_at"),
    supabase.from("task_checklist_items").select("id, text, done, position").eq("task_id", taskId).order("position").order("created_at"),
    supabase.from("task_links").select(`task_b, other:tasks!task_links_task_b_fkey(${REF})`).eq("task_a", taskId),
    supabase.from("task_links").select(`task_a, other:tasks!task_links_task_a_fkey(${REF})`).eq("task_b", taskId),
    task.parent_id ? supabase.from("tasks").select(REF).eq("id", task.parent_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("task_documents").select("id, title, url, kind").eq("task_id", taskId).order("created_at"),
    task.project_id
      ? supabase.from("sprints").select("id").eq("project_id", task.project_id).eq("status", "active").maybeSingle()
      : Promise.resolve({ data: null }),
    task.project_id
      ? supabase.from("subprojects").select("id, project_id, name, active").eq("project_id", task.project_id).eq("active", true).order("name")
      : Promise.resolve({ data: [] }),
    supabase.from("task_timers").select("started_at, accumulated_seconds, status").eq("user_id", user.id).eq("task_id", taskId).maybeSingle(),
    // Projektet du senast registrerade tid på hos den här kunden – förväljs nästa gång
    task.project_id
      ? supabase
          .from("time_entries")
          .select("subproject_id")
          .eq("user_id", user.id)
          .eq("project_id", task.project_id)
          .not("subproject_id", "is", null)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Historiken visas inte för kunder (databasen lämnar heller inte ut den)
    viewerIsCustomer
      ? Promise.resolve({ data: [] })
      : supabase
          .from("task_events")
          .select("id, field, old_value, new_value, created_at, actor:profiles!task_events_actor_id_fkey(full_name, email)")
          .eq("task_id", taskId)
          .order("created_at", { ascending: true })
          .limit(300),
    supabase.from("task_watchers").select("user_id, profiles!task_watchers_user_id_fkey(full_name, email)").eq("task_id", taskId),
    task.project_id
      ? supabase.from("releases").select("id, name, status").eq("project_id", task.project_id).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    // Kunder får inget (databasen lämnar inte ut det)
    viewerIsCustomer
      ? Promise.resolve({ data: [] })
      : supabase.from("task_git_links").select("id, repo, kind, ref, title, url, state, environment, updated_at").eq("task_id", taskId).order("updated_at", { ascending: false }).limit(50),
  ]);
  const links = [...(linkA ?? []), ...(linkB ?? [])]
    .map((l) => l.other as unknown as RefRow | null)
    .filter((t): t is RefRow => Boolean(t))
    .map(toRef);
  const reads: TaskRead[] = (readRows ?? []).map((r) => {
    const p = r.profiles as unknown as { full_name: string | null; email: string | null } | null;
    return { user_id: r.user_id, seen_at: r.seen_at, name: p ? (p.full_name ?? p.email) : null };
  });
  const columns: StatusColumn[] = (columnRows ?? []).map((c) => ({ id: c.id, name: c.name, task_status: c.task_status }));

  const files = (comments ?? []).flatMap((c) => c.comment_attachments as { path: string }[]);
  const urls = new Map<string, string>();
  // Timpriser hämtas bara för personalen – databasen lämnar aldrig ut dem till kunder
  const subIds = ((subprojectRows ?? []) as { id: string }[]).map((sp) => sp.id);
  const subRates = viewerIsCustomer ? new Map() : await subprojectMoney(supabase, subIds);
  if (files.length) {
    const { data: signed } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(
        files.map((f) => f.path),
        LINK_SECONDS,
      );
    signed?.forEach((s) => s.path && s.signedUrl && urls.set(s.path, s.signedUrl));
  }

  const project = task.projects as unknown as { name: string; code: string | null } | null;
  return {
    id: task.id,
    key: task.jira_issue_key ?? (project?.code && task.number ? `${project.code}-${task.number}` : null),
    release_id: task.release_id ?? null,
    releases: (releaseRows ?? []) as TaskDetail["releases"],
    git: (gitRows ?? []) as TaskDetail["git"],
    title: task.title,
    description: task.description,
    status: task.status,
    estimate_hours: task.estimate_hours,
    due_date: task.due_date,
    assignee_id: task.assignee_id,
    assigned_by_name: (() => {
      const a = task.assigner as unknown as { full_name: string | null; email: string | null } | null;
      return a ? (a.full_name ?? a.email) : null;
    })(),
    assigned_at: task.assigned_at,
    epic_id: task.epic_id,
    project_id: task.project_id,
    project_name: project?.name ?? null,
    created_at: task.created_at,
    priority: (task.priority === "urgent" ? "high" : task.priority) as Priority,
    figma_url: task.figma_url,
    ai_generated: task.ai_generated,
    source: task.source,
    parent: parentRow ? toRef(parentRow as unknown as RefRow) : null,
    subtasks: ((subRows ?? []) as unknown as RefRow[]).map(toRef),
    checklist: (checkRows ?? []) as ChecklistItem[],
    links,
    documents: (docRows ?? []) as TaskDocument[],
    sprint_id: task.sprint_id,
    board_column_id: task.board_column_id ?? null,
    time_spent: Number(((await timeTotal).data as { hours: number | string }[] | null)?.[0]?.hours ?? 0),
    active_sprint_id: activeSprint?.id ?? null,
    // Kunder får aldrig timpriser (de hämtas inte ens)
    subprojects: ((subprojectRows ?? []) as { id: string }[]).map((sp) => ({ ...sp, hourly_rate: subRates.get(sp.id)?.hourly_rate ?? null })) as Subproject[],
    last_subproject_id: ((subprojectRows ?? []) as unknown as { id: string }[]).some((sp) => sp.id === lastEntry?.subproject_id) ? (lastEntry?.subproject_id ?? null) : null,
    active_timer: timerRow ? { status: timerRow.status as "running" | "paused", started_at: timerRow.started_at, accumulated_seconds: timerRow.accumulated_seconds } : null,
    reads,
    columns,
    support: supportInfoFromRow(task),
    created_by_name: (() => {
      const r = task.reporter as unknown as { full_name: string | null; email: string | null } | null;
      return r ? (r.full_name ?? r.email) : null;
    })(),
    history: ((eventRows ?? []) as unknown as { id: number; field: TaskEvent["field"]; old_value: string | null; new_value: string | null; created_at: string; actor: { full_name: string | null; email: string | null } | null }[]).map(
      (e): TaskEvent => ({
        id: e.id,
        field: e.field,
        old_value: e.old_value,
        new_value: e.new_value,
        created_at: e.created_at,
        actor_name: e.actor ? (e.actor.full_name ?? e.actor.email) : null,
      }),
    ),
    watching: (watcherRows ?? []).some((w) => w.user_id === user.id),
    watchers: (watcherRows ?? []).map((w) => {
      const p = w.profiles as unknown as { full_name: string | null; email: string | null } | null;
      return { id: w.user_id, name: p ? (p.full_name ?? p.email) : null };
    }),
    comments: (comments ?? []).map(
      (c): Comment => ({
        id: c.id,
        body: c.body,
        created_at: c.created_at,
        author_id: c.author_id,
        author_name: (c.profiles as unknown as { full_name: string | null } | null)?.full_name ?? null,
        attachments: (c.comment_attachments as { id: string; path: string; name: string; size: number | null; mime_type: string | null }[]).map(
          (a) => ({ id: a.id, name: a.name, size: a.size, mime_type: a.mime_type, url: urls.get(a.path) ?? null }),
        ),
        reactions: toReactions(
          (c.comment_reactions ?? []) as unknown as { user_id: string; emoji: string; profiles: { full_name: string | null } | null }[],
          user.id,
        ),
      }),
    ),
  };
}

function toReactions(rows: { user_id: string; emoji: string; profiles: { full_name: string | null } | null }[], me: string) {
  const byEmoji = new Map<string, { count: number; mine: boolean; names: string[] }>();
  for (const r of rows) {
    const e = byEmoji.get(r.emoji) ?? { count: 0, mine: false, names: [] };
    e.count += 1;
    e.mine ||= r.user_id === me;
    if (r.profiles?.full_name) e.names.push(r.profiles.full_name);
    byEmoji.set(r.emoji, e);
  }
  return [...byEmoji.entries()].map(([emoji, v]) => ({ emoji, ...v }));
}

/** Sätter eller tar bort din reaktion på en kommentar. */
export async function toggleReaction(commentId: string, emoji: string, on: boolean): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {}; // demoläge: reaktionen visas men sparas inte
  const { supabase, user } = await requireUser();
  const { error } = on
    ? await supabase.from("comment_reactions").upsert({ comment_id: commentId, user_id: user.id, emoji }, { onConflict: "comment_id,user_id,emoji", ignoreDuplicates: true })
    : await supabase.from("comment_reactions").delete().eq("comment_id", commentId).eq("user_id", user.id).eq("emoji", emoji);
  return error ? { error: tr("Reaktionen kunde inte sparas.") } : {};
}

export type UploadedFile = { path: string; name: string; size: number; mime_type: string };

/**
 * Sparar en kommentar. Filerna har redan laddats upp från webbläsaren till
 * <task-id>/… i bucketen; här kopplas de till kommentaren.
 */
export async function addComment(taskId: string, body: string, files: UploadedFile[], mentionIds: string[] = []): Promise<Result> {
  const tr = await getT();
  const text = body.trim();
  if (!text && files.length === 0) return { error: tr("Skriv något eller bifoga en fil.") };
  if (!isSupabaseConfigured) return { error: tr("Demoläge – kommentarer sparas inte.") };
  if (files.some((f) => !f.path.startsWith(`${taskId}/`))) return { error: tr("Ogiltig fil.") };

  const { supabase, user } = await requireUser();
  const { data: comment, error } = await supabase
    .from("task_comments")
    .insert({ task_id: taskId, body: text, author_id: user.id })
    .select("id")
    .single();
  if (error || !comment) return { error: tr("Kommentaren kunde inte sparas.") };

  if (files.length) {
    const { error: fileError } = await supabase
      .from("comment_attachments")
      .insert(files.map((f) => ({ path: f.path, name: f.name, size: f.size, mime_type: f.mime_type, comment_id: comment.id })));
    if (fileError) return { error: tr("Kommentaren sparades, men bilagorna kunde inte kopplas.") };
  }
  if (mentionIds.length) await notifyMentions(taskId, mentionIds, "en kommentar");
  sendEmailsSoon();
  return {};
}

/** Skickar notis till personer som @-nämnts (inte dig själv). */
export async function notifyMentions(taskId: string, userIds: string[], where: "en kommentar" | "en beskrivning"): Promise<void> {
  if (!isSupabaseConfigured || userIds.length === 0) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("notify_mentions", { p_task: taskId, p_users: [...new Set(userIds)], p_where: where });
  if (error) console.error("notify_mentions:", error.message);
}

/** Skapar en epic i ett projekt (eller returnerar den som redan heter så). */
export async function createEpic(projectId: string, name: string, color: EpicColor = "yellow"): Promise<Result & { epic?: Epic }> {
  const tr = await getT();
  const clean = name.trim();
  if (!clean) return { error: tr("Ge epicen ett namn.") };
  if (!EPIC_COLOR_KEYS.includes(color)) return { error: tr("Okänd färg.") };
  if (!isSupabaseConfigured) return { epic: { id: `demo-${crypto.randomUUID()}`, project_id: projectId, name: clean, color } };

  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("epics")
    .insert({ project_id: projectId, name: clean, color, created_by: user.id })
    .select("id, project_id, name, color")
    .single();

  if (error?.code === "23505") {
    const { data: existing } = await supabase
      .from("epics")
      .select("id, project_id, name, color")
      .eq("project_id", projectId)
      .eq("name", clean)
      .single();
    if (existing) return { epic: existing };
  }
  if (error || !data) return { error: tr("Epicen kunde inte skapas.") };
  refresh();
  return { epic: data };
}

/** Byter namn och/eller färg på en epic. Bara admin och projektledare (styrs av RLS). */
export async function updateEpic(epicId: string, change: { name?: string; color?: EpicColor }): Promise<Result> {
  const tr = await getT();
  if (change.name !== undefined && !change.name.trim()) return { error: tr("Epicen måste ha ett namn.") };
  if (change.color !== undefined && !EPIC_COLOR_KEYS.includes(change.color)) return { error: tr("Okänd färg.") };
  if (!isSupabaseConfigured) return {};

  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("epics")
    .update({ ...change, ...(change.name !== undefined && { name: change.name.trim() }) })
    .eq("id", epicId)
    .select("id");
  if (error?.code === "23505") return { error: tr("Det finns redan en epic med det namnet i projektet.") };
  if (error) return { error: tr("Epicen kunde inte sparas.") };
  if (!data?.length) return { error: tr("Bara projektets medlemmar och admin kan ändra epics.") };
  refresh();
  return {};
}

/** Tar bort en epic. Ärendena finns kvar men blir utan epic. */
export async function deleteEpic(epicId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("epics").delete().eq("id", epicId).select("id");
  if (error) return { error: tr("Epicen kunde inte tas bort.") };
  if (!data?.length) return { error: tr("Bara projektets medlemmar och admin kan ta bort epics.") };
  refresh();
  return {};
}

/** Projektets statuskolumner – används av statusväljaren direkt i listorna. */
export async function getProjectColumns(projectId: string): Promise<StatusColumn[]> {
  if (!isSupabaseConfigured) {
    const { columns } = await getBoardView(null);
    return columns.map((c) => ({ id: c.byProject[projectId] ?? Object.values(c.byProject)[0] ?? c.key, name: c.name, task_status: c.task_status }));
  }
  const supabase = await createClient();
  const { data } = await supabase
    .from("board_columns")
    .select("id, name, position, task_status, boards!inner(project_id)")
    .eq("boards.project_id", projectId)
    .order("position", { ascending: true });
  return (data ?? []).map((c) => ({ id: c.id, name: c.name, task_status: c.task_status }));
}

/**
 * Byter status genom att flytta ärendet sist i en annan kolumn på projektets bräde.
 * Kolumnens status (t.ex. "Klart") följer med.
 */
export async function moveTaskToColumn(taskId: string, columnId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();

  const [{ data: column }, { data: before }] = await Promise.all([
    supabase.from("board_columns").select("task_status, boards(project_id)").eq("id", columnId).maybeSingle(),
    supabase.from("tasks").select("status, project_id").eq("id", taskId).maybeSingle(),
  ]);
  if (!column) return { error: tr("Kolumnen finns inte.") };
  // Kolumnen måste höra till ärendets eget projekt – annars försvinner ärendet från sitt bräde
  const columnProject = (column.boards as unknown as { project_id: string } | null)?.project_id;
  if (before && columnProject && before.project_id !== columnProject) return { error: tr("Kolumnen finns inte.") };

  const { data: last } = await supabase
    .from("tasks")
    .select("sort_order")
    .eq("board_column_id", columnId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const status = column.task_status;
  const { data, error } = await supabase
    .from("tasks")
    .update({
      board_column_id: columnId,
      sort_order: (last?.sort_order ?? -1) + 1,
      // Klar-datumet sätts bara när statusen faktiskt ändras (inte när man flyttar om inom Klart)
      ...(status && status !== before?.status && { status, completed_at: status === "done" ? new Date().toISOString() : null }),
    })
    .eq("id", taskId)
    .select("id");
  if (error || !data?.length) return { error: tr("Du har inte behörighet att ändra status på det här ärendet.") };

  if (status === "done" && before?.status !== "done") await suggestTimeOnDone(taskId);
  // Statusbyte kan ge notiser (t.ex. kundens mejl när ett supportärende påbörjas eller löses) – skicka direkt
  if (status && status !== before?.status) sendEmailsSoon();

  refresh();
  revalidatePath("/veckoplan");
  return {};
}

/**
 * När ett ärende blir klart: ett tidsförslag för idag (estimat minus redan lagd tid)
 * som väntar på ditt godkännande i Tidrapportering. Utan estimat: 0 h som du fyller i.
 * Bara ett förslag per ärende och person.
 */
export async function suggestTimeOnDone(taskId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { supabase, user } = await requireUser();
  const [{ data: task }, { data: totals }] = await Promise.all([
    supabase.from("tasks").select("project_id, title, estimate_hours").eq("id", taskId).maybeSingle(),
    supabase.rpc("task_time_totals", { task_ids: [taskId] }),
  ]);
  if (!task) return;
  const spent = Number((totals as { hours: number | string }[] | null)?.[0]?.hours ?? 0);
  const rest = task.estimate_hours != null ? Math.max(0, Number(task.estimate_hours) - spent) : 0;
  const { error } = await supabase.from("time_entries").upsert(
    {
      user_id: user.id,
      project_id: task.project_id,
      task_id: taskId,
      date: todayInTz(await getTimeZone()), // användarens lokala dag
      hours: Math.min(24, Math.round(rest * 4) / 4),
      status: "pending",
      source_key: `done:${taskId}`,
    },
    { onConflict: "user_id,source_key", ignoreDuplicates: true },
  );
  if (error) console.error("suggestTimeOnDone:", error.message);
  revalidatePath("/tidrapportering");
}

/** Status för en deluppgift (de ligger inte på brädet, så ingen kolumn). */
export async function setSubtaskDone(taskId: string, done: boolean): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  // Ligger ärendet på ett bräde flyttas det till en kolumn med rätt status
  const { data: current } = await supabase.from("tasks").select("board_column_id, board_columns(board_id)").eq("id", taskId).maybeSingle();
  const boardId = (current?.board_columns as unknown as { board_id: string } | null)?.board_id;
  let columnId: string | undefined;
  if (boardId) {
    const { data: col } = await supabase
      .from("board_columns")
      .select("id")
      .eq("board_id", boardId)
      .eq("task_status", done ? "done" : "todo")
      .order("position")
      .limit(1)
      .maybeSingle();
    columnId = col?.id;
  }
  const { data, error } = await supabase
    .from("tasks")
    .update({ status: done ? "done" : "todo", completed_at: done ? new Date().toISOString() : null, ...(columnId && { board_column_id: columnId }) })
    .eq("id", taskId)
    .select("id");
  if (error || !data?.length) return { error: tr("Deluppgiften kunde inte sparas.") };
  if (done) await suggestTimeOnDone(taskId);
  refresh();
  return {};
}

/** Skapar en deluppgift (ärver projekt och sprint från huvudärendet). */
export async function createSubtask(
  parentId: string,
  input: { title: string; assignee_id: string | null; estimate_hours: number | null },
): Promise<Result & { task?: TaskRef }> {
  const tr = await getT();
  const title = input.title.trim();
  if (!title) return { error: tr("Skriv vad som ska göras.") };
  if (input.estimate_hours != null && (!Number.isFinite(input.estimate_hours) || input.estimate_hours < 0 || input.estimate_hours > 1000)) {
    return { error: tr("Estimatet ska vara mellan 0 och 1000 timmar.") };
  }
  if (!isSupabaseConfigured) {
    return { task: { id: `demo-${crypto.randomUUID()}`, key: null, title, status: "todo", assignee_id: input.assignee_id, estimate_hours: input.estimate_hours } };
  }
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      parent_id: parentId,
      title,
      status: "todo",
      // Inget val = jag själv. "Ingen tilldelad" (null) ska förbli ingen.
      assignee_id: input.assignee_id === undefined ? user.id : input.assignee_id,
      estimate_hours: input.estimate_hours,
      created_by: user.id,
    })
    .select(REF)
    .single();
  if (error || !data) {
    console.error("createSubtask:", error?.message);
    return { error: tr("Deluppgiften kunde inte skapas.") };
  }
  sendEmailsSoon();
  refresh();
  return { task: toRef(data as unknown as RefRow) };
}

/** Tar bort ett ärende (t.ex. en deluppgift). */
export async function deleteTask(taskId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("tasks").delete().eq("id", taskId).select("id");
  if (error || !data?.length) return { error: tr("Du har inte behörighet att ta bort det här.") };
  refresh();
  return {};
}

// ---------- Checklista ----------
export async function addChecklistItem(taskId: string, text: string): Promise<Result & { item?: ChecklistItem }> {
  const tr = await getT();
  const clean = text.trim();
  if (!clean) return { error: tr("Skriv något.") };
  if (!isSupabaseConfigured) return { item: { id: `demo-${crypto.randomUUID()}`, text: clean, done: false, position: Date.now() } };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("task_checklist_items")
    .insert({ task_id: taskId, text: clean, position: Math.floor(Date.now() / 1000) })
    .select("id, text, done, position")
    .single();
  if (error || !data) return { error: tr("Punkten kunde inte sparas.") };
  return { item: data };
}

export async function updateChecklistItem(id: string, change: { done?: boolean; text?: string }): Promise<Result> {
  const tr = await getT();
  if (change.text !== undefined && !change.text.trim()) return deleteChecklistItem(id);
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  // Bara de fält som får ändras, och kontrollera att raden faktiskt ändrades (RLS kan stoppa tyst)
  const clean = {
    ...(typeof change.done === "boolean" && { done: change.done }),
    ...(typeof change.text === "string" && { text: change.text.trim() }),
  };
  const { data, error } = await supabase.from("task_checklist_items").update(clean).eq("id", id).select("id");
  return error || !data?.length ? { error: tr("Punkten kunde inte sparas.") } : {};
}

export async function deleteChecklistItem(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("task_checklist_items").delete().eq("id", id).select("id");
  return error || !data?.length ? { error: tr("Punkten kunde inte tas bort.") } : {};
}

// ---------- Länkade ärenden ----------
const pair = (a: string, b: string) => (a < b ? { task_a: a, task_b: b } : { task_a: b, task_b: a });

export async function linkTasks(a: string, b: string): Promise<Result> {
  const tr = await getT();
  if (a === b) return { error: tr("Ett ärende kan inte länkas till sig självt.") };
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data: rows } = await supabase.from("tasks").select("project_id").in("id", [a, b]);
  if (rows?.length === 2 && rows[0].project_id !== rows[1].project_id) return { error: tr("Länkade ärenden måste ligga i samma projekt.") };
  const { error } = await supabase.from("task_links").upsert(pair(a, b), { ignoreDuplicates: true });
  return error ? { error: tr("Länken kunde inte sparas.") } : {};
}

export async function unlinkTasks(a: string, b: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const p = pair(a, b);
  const { data, error } = await supabase.from("task_links").delete().eq("task_a", p.task_a).eq("task_b", p.task_b).select("task_a");
  return error || !data?.length ? { error: tr("Länken kunde inte tas bort.") } : {};
}

/** Sök ärenden på titel eller nyckel (t.ex. "HIL-12"). Med projectId: bara i det projektet. */
export async function searchTasks(query: string, excludeId?: string, projectId?: string | null): Promise<TaskRef[]> {
  if (!isSupabaseConfigured) return [];
  const { supabase } = await requireUser();
  const q = query.trim();
  let req = supabase.from("tasks").select(REF).eq("is_event", false).order("updated_at", { ascending: false }).limit(12);
  if (projectId) req = req.eq("project_id", projectId);
  const key = /^([A-Za-z]+)-(\d+)$/.exec(q);
  if (key) {
    const { data: projects } = await supabase.from("projects").select("id").ilike("code", key[1]);
    req = req.eq("number", Number(key[2])).in("project_id", (projects ?? []).map((p) => p.id));
  }
  else if (q) req = req.ilike("title", `%${q.replace(/[%_]/g, "")}%`);
  if (excludeId) req = req.neq("id", excludeId);
  const { data, error } = await req;
  if (error) {
    console.error("searchTasks:", error.message);
    return [];
  }
  return (data as unknown as RefRow[]).map(toRef);
}

/** Slår upp ärendenycklar som "HT-42" (projektets nyckel + nummer, eller Jira-nyckel) så att de kan visas som ärendekort i text. */
export async function resolveTaskKeys(keys: string[]): Promise<Record<string, TaskRef & { project_id: string | null }>> {
  if (!isSupabaseConfigured) return {};
  const wanted = [...new Set(keys)].filter((k) => /^[A-Z][A-Z0-9]{1,9}-\d{1,6}$/.test(k)).slice(0, 30);
  if (!wanted.length) return {};
  const { supabase } = await requireUser();
  const parsed = wanted.map((k) => ({ key: k, code: k.slice(0, k.lastIndexOf("-")), number: Number(k.slice(k.lastIndexOf("-") + 1)) }));
  const { data: projects } = await supabase.from("projects").select("id, code").in("code", [...new Set(parsed.map((p) => p.code))]);
  const idByCode = new Map((projects ?? []).map((p) => [p.code as string, p.id as string]));
  const out: Record<string, TaskRef & { project_id: string | null }> = {};
  const ids = [...idByCode.values()];
  const [{ data: byNumber }, { data: byJira }] = await Promise.all([
    ids.length
      ? supabase.from("tasks").select(`${REF}, project_id`).eq("is_event", false).in("project_id", ids).in("number", parsed.map((p) => p.number))
      : Promise.resolve({ data: [] }),
    supabase.from("tasks").select(`${REF}, project_id, jira_issue_key`).eq("is_event", false).in("jira_issue_key", wanted),
  ]);
  for (const row of (byNumber ?? []) as unknown as (RefRow & { project_id: string | null })[]) {
    const ref = toRef(row);
    if (ref.key && wanted.includes(ref.key)) out[ref.key] = { ...ref, project_id: row.project_id };
  }
  for (const row of (byJira ?? []) as unknown as (RefRow & { project_id: string | null; jira_issue_key?: string })[]) {
    const k = (row as { jira_issue_key?: string }).jira_issue_key;
    if (k && !out[k]) out[k] = { ...toRef(row), key: k, project_id: row.project_id };
  }
  return out;
}

/**
 * Markerar att du har öppnat ärendet nu (visas som "Sedd" för andra).
 * Ritar inte om sidan – det syns för andra nästa gång de laddar, och gör att ärendet öppnas snabbare.
 */
export async function markTaskSeen(taskId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("task_reads")
    .upsert({ task_id: taskId, user_id: user.id, seen_at: new Date().toISOString() }, { onConflict: "task_id,user_id" });
  if (error) console.error("markTaskSeen:", error.message);
}

// ---------- Ordning i projektets ärendelista ----------

/** Sparar ny ordning (dra upp/ner). Skicka bara ärendena vars plats ändrats. */
export async function reorderTasks(projectId: string, changes: { id: string; list_order: number }[]): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured || changes.length === 0) return {};
  const { supabase } = await requireUser();
  const results = await Promise.all(
    changes.map((c) => supabase.from("tasks").update({ list_order: c.list_order }).eq("id", c.id).eq("project_id", projectId)),
  );
  if (results.some((r) => r.error)) return { error: tr("Ordningen kunde inte sparas.") };
  revalidatePath(`/kunder/${projectId}`);
  return {};
}

// ---------- Google Docs/Sheets på ett ärende ----------

const docKind = (url: string): TaskDocument["kind"] =>
  /docs\.google\.com\/document/.test(url)
    ? "doc"
    : /docs\.google\.com\/spreadsheets/.test(url)
      ? "sheet"
      : /docs\.google\.com\/presentation/.test(url)
        ? "slides"
        : "other";

export async function addTaskDocument(taskId: string, url: string, title = ""): Promise<Result & { document?: TaskDocument }> {
  const tr = await getT();
  const clean = url.trim();
  if (!/^https:\/\//.test(clean)) return { error: tr("Klistra in en länk som börjar med https://") };
  const kind = docKind(clean);
  const name = title.trim() || (kind === "sheet" ? "Google Sheets" : kind === "doc" ? "Google Docs" : kind === "slides" ? "Google Slides" : "Länk");
  if (!isSupabaseConfigured) return { document: { id: `demo-${crypto.randomUUID()}`, title: name, url: clean, kind } };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("task_documents")
    .insert({ task_id: taskId, title: name, url: clean, kind })
    .select("id, title, url, kind")
    .single();
  if (error || !data) return { error: tr("Länken kunde inte sparas.") };
  return { document: data as TaskDocument };
}

export async function deleteTaskDocument(id: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("task_documents").delete().eq("id", id).select("id");
  return error || !data?.length ? { error: tr("Länken kunde inte tas bort.") } : {};
}

/** Följ eller sluta följa ett ärende: följare får aviseringar om nya kommentarer och ändringar. */
export async function setTaskWatching(taskId: string, on: boolean): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr("Demoläge – det sparas inte.") };
  const { supabase, user } = await requireUser();
  const { error } = on
    ? await supabase.from("task_watchers").upsert({ task_id: taskId, user_id: user.id }, { onConflict: "task_id,user_id", ignoreDuplicates: true })
    : await supabase.from("task_watchers").delete().eq("task_id", taskId).eq("user_id", user.id);
  return error ? { error: tr("Det gick inte att ändra. Försök igen.") } : {};
}

export type TaskPeek = {
  id: string;
  key: string;
  title: string;
  status: Task["status"];
  /** Kolumnens namn på brädet, t.ex. "Granskning" */
  column: string | null;
  assignee_name: string | null;
  assignee_avatar: string | null;
  project_name: string | null;
  estimate_hours: number | null;
  due_date: string | null;
};

/** Kort sammanfattning av ett ärende utifrån nyckeln (t.ex. "HIL-12") – visas när man pekar på en ärendenyckel. */
export async function peekTask(key: string): Promise<TaskPeek | null> {
  const m = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,6})$/.exec(key.trim());
  if (!m) return null;
  const wanted = `${m[1].toUpperCase()}-${m[2]}`;

  if (!isSupabaseConfigured) {
    const view = await getBoardView(null);
    const card = view.cards.find((c) => c.key === wanted);
    if (!card) return null;
    return {
      id: card.id,
      key: wanted,
      title: card.title,
      status: card.status,
      column: view.columns.find((c) => c.byProject[card.project_id] === card.board_column_id)?.name ?? null,
      assignee_name: card.assignee_name,
      assignee_avatar: null,
      project_name: (card as { project_name?: string }).project_name ?? null,
      estimate_hours: card.estimate_hours,
      due_date: card.due_date,
    };
  }

  const { supabase } = await requireUser();
  const FIELDS = "id, title, status, estimate_hours, due_date, board_column_id, assignee_id, project_id";
  type Row = { id: string; title: string; status: Task["status"]; estimate_hours: number | null; due_date: string | null; board_column_id: string | null; assignee_id: string | null; project_id: string | null };
  // Bokstäver och siffror bara (se mönstret ovan), så ilike blir en exakt jämförelse utan skiftläge
  const { data: projects } = await supabase.from("projects").select("id, name").ilike("code", m[1]);
  let row: Row | null = null;
  if (projects?.length) {
    const { data } = await supabase.from("tasks").select(FIELDS).eq("is_event", false).eq("number", Number(m[2])).in("project_id", projects.map((p) => p.id)).limit(1);
    row = (data?.[0] as Row | undefined) ?? null;
  }
  if (!row) {
    const { data } = await supabase.from("tasks").select(FIELDS).eq("is_event", false).eq("jira_issue_key", wanted).limit(1);
    row = (data?.[0] as Row | undefined) ?? null;
  }
  if (!row) return null;

  const [column, person, project] = await Promise.all([
    row.board_column_id ? supabase.from("board_columns").select("name").eq("id", row.board_column_id).maybeSingle() : null,
    row.assignee_id ? supabase.from("profiles").select("full_name, email, avatar_url").eq("id", row.assignee_id).maybeSingle() : null,
    row.project_id && !projects?.some((p) => p.id === row!.project_id) ? supabase.from("projects").select("id, name").eq("id", row.project_id).maybeSingle() : null,
  ]);
  return {
    id: row.id,
    key: wanted,
    title: row.title,
    status: row.status,
    column: column?.data?.name ?? null,
    assignee_name: person?.data ? (person.data.full_name ?? person.data.email) : null,
    assignee_avatar: person?.data?.avatar_url ?? null,
    project_name: projects?.find((p) => p.id === row!.project_id)?.name ?? project?.data?.name ?? null,
    estimate_hours: row.estimate_hours,
    due_date: row.due_date,
  };
}
