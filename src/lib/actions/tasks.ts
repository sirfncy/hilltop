"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { EPIC_COLOR_KEYS, type EpicColor } from "@/lib/epicColors";
import type { Comment, Epic, StatusColumn, TaskDetail, TaskRead } from "@/lib/types";

type Result = { error?: string };

const BUCKET = "attachments";
const LINK_SECONDS = 60 * 60; // nedladdningslänkar gäller en timme

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

function refresh() {
  revalidatePath("/braden");
  revalidatePath("/projekt", "layout");
}

export type TaskPatch = {
  title?: string;
  description?: string | null;
  assignee_id?: string | null;
  estimate_hours?: number | null;
  epic_id?: string | null;
};

/** Ändrar fält på en task. Vem som får ändra styrs av RLS i databasen. */
export async function updateTask(taskId: string, patch: TaskPatch): Promise<Result> {
  if (patch.title !== undefined && !patch.title.trim()) return { error: "Titeln kan inte vara tom." };
  if (patch.estimate_hours != null && (!Number.isFinite(patch.estimate_hours) || patch.estimate_hours < 0 || patch.estimate_hours > 1000)) {
    return { error: "Estimatet ska vara mellan 0 och 1000 timmar." };
  }
  if (!isSupabaseConfigured) return {}; // demoläge: inget sparas

  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("tasks")
    .update({ ...patch, ...(patch.title !== undefined && { title: patch.title.trim() }) })
    .eq("id", taskId)
    .select("id");

  if (error) {
    return { error: error.message.includes("Epicen") ? "Epicen hör till ett annat projekt." : "Ändringen kunde inte sparas." };
  }
  if (!data?.length) return { error: "Du har inte behörighet att ändra den här tasken." };
  refresh();
  return {};
}

/**
 * All info om en task, med kommentarer och bilagor. null i demoläge eller om den inte finns.
 * markSeen: markera samtidigt att du har sett ärendet (ett anrop i stället för två).
 */
export async function getTaskDetail(taskId: string, { markSeen = false }: { markSeen?: boolean } = {}): Promise<TaskDetail | null> {
  if (!isSupabaseConfigured) return null;
  const { supabase, user } = await requireUser();

  const { data: task } = await supabase
    .from("tasks")
    .select(
      "id, number, title, description, status, estimate_hours, due_date, assignee_id, assigned_at, epic_id, project_id, created_at, jira_issue_key, projects(name, code), assigner:profiles!tasks_assigned_by_fkey(full_name, email)",
    )
    .eq("id", taskId)
    .maybeSingle();
  if (!task) return null;

  // Kommentarer, läsningar och statuskolumner hämtas samtidigt – och "sedd" sparas
  const [{ data: comments }, { data: readRows }, { data: columnRows }] = await Promise.all([
    supabase
      .from("task_comments")
      .select(
        "id, body, created_at, author_id, profiles!task_comments_author_id_fkey(full_name), comment_attachments(id, path, name, size, mime_type)",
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
  ]);
  const reads: TaskRead[] = (readRows ?? []).map((r) => {
    const p = r.profiles as unknown as { full_name: string | null; email: string | null } | null;
    return { user_id: r.user_id, seen_at: r.seen_at, name: p ? (p.full_name ?? p.email) : null };
  });
  const columns: StatusColumn[] = (columnRows ?? []).map((c) => ({ id: c.id, name: c.name, task_status: c.task_status }));

  const files = (comments ?? []).flatMap((c) => c.comment_attachments as { path: string }[]);
  const urls = new Map<string, string>();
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
    reads,
    columns,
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
      }),
    ),
  };
}

export type UploadedFile = { path: string; name: string; size: number; mime_type: string };

/**
 * Sparar en kommentar. Filerna har redan laddats upp från webbläsaren till
 * <task-id>/… i bucketen; här kopplas de till kommentaren.
 */
export async function addComment(taskId: string, body: string, files: UploadedFile[]): Promise<Result> {
  const text = body.trim();
  if (!text && files.length === 0) return { error: "Skriv något eller bifoga en fil." };
  if (!isSupabaseConfigured) return { error: "Demoläge – kommentarer sparas inte." };
  if (files.some((f) => !f.path.startsWith(`${taskId}/`))) return { error: "Ogiltig fil." };

  const { supabase, user } = await requireUser();
  const { data: comment, error } = await supabase
    .from("task_comments")
    .insert({ task_id: taskId, body: text, author_id: user.id })
    .select("id")
    .single();
  if (error || !comment) return { error: "Kommentaren kunde inte sparas." };

  if (files.length) {
    const { error: fileError } = await supabase
      .from("comment_attachments")
      .insert(files.map((f) => ({ ...f, comment_id: comment.id })));
    if (fileError) return { error: "Kommentaren sparades, men bilagorna kunde inte kopplas." };
  }
  return {};
}

/** Skapar en epic i ett projekt (eller returnerar den som redan heter så). */
export async function createEpic(projectId: string, name: string, color: EpicColor = "yellow"): Promise<Result & { epic?: Epic }> {
  const clean = name.trim();
  if (!clean) return { error: "Ge epicen ett namn." };
  if (!EPIC_COLOR_KEYS.includes(color)) return { error: "Okänd färg." };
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
  if (error || !data) return { error: "Epicen kunde inte skapas." };
  refresh();
  return { epic: data };
}

/** Byter namn och/eller färg på en epic. Bara admin och projektledare (styrs av RLS). */
export async function updateEpic(epicId: string, change: { name?: string; color?: EpicColor }): Promise<Result> {
  if (change.name !== undefined && !change.name.trim()) return { error: "Epicen måste ha ett namn." };
  if (change.color !== undefined && !EPIC_COLOR_KEYS.includes(change.color)) return { error: "Okänd färg." };
  if (!isSupabaseConfigured) return {};

  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("epics")
    .update({ ...change, ...(change.name !== undefined && { name: change.name.trim() }) })
    .eq("id", epicId)
    .select("id");
  if (error?.code === "23505") return { error: "Det finns redan en epic med det namnet i projektet." };
  if (error) return { error: "Epicen kunde inte sparas." };
  if (!data?.length) return { error: "Bara admin och projektledare kan ändra epics." };
  refresh();
  return {};
}

/** Tar bort en epic. Ärendena finns kvar men blir utan epic. */
export async function deleteEpic(epicId: string): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("epics").delete().eq("id", epicId).select("id");
  if (error) return { error: "Epicen kunde inte tas bort." };
  if (!data?.length) return { error: "Bara admin och projektledare kan ta bort epics." };
  refresh();
  return {};
}

/**
 * Byter status genom att flytta ärendet sist i en annan kolumn på projektets bräde.
 * Kolumnens status (t.ex. "Klart") följer med.
 */
export async function moveTaskToColumn(taskId: string, columnId: string): Promise<Result> {
  if (!isSupabaseConfigured) return {};
  const { supabase } = await requireUser();

  const { data: column } = await supabase.from("board_columns").select("task_status").eq("id", columnId).maybeSingle();
  if (!column) return { error: "Kolumnen finns inte." };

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
      ...(status && { status, completed_at: status === "done" ? new Date().toISOString() : null }),
    })
    .eq("id", taskId)
    .select("id");
  if (error || !data?.length) return { error: "Du har inte behörighet att ändra status på det här ärendet." };

  refresh();
  revalidatePath("/veckoplan");
  return {};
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
