"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sendEmailsSoon } from "@/lib/email/notifications";
import { suggestTimeOnDone } from "@/lib/actions/tasks";

type Result = { error?: string };

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/**
 * Flyttar ett kort till en kolumn och sparar ny ordning för kolumnen.
 * `orderedIds` = alla kort i målkolumnen i den ordning de ska ligga.
 * Rättigheter (vem som får flytta vad) styrs av RLS i databasen.
 */
export async function moveCard(cardId: string, toColumnId: string, orderedIds: string[]): Promise<Result> {
  if (!isSupabaseConfigured) return {}; // demoläge: inget sparas
  const { supabase } = await requireUser();

  const { data: column } = await supabase
    .from("board_columns")
    .select("task_status")
    .eq("id", toColumnId)
    .single();

  const status = column?.task_status ?? null;
  const { data: before } = await supabase.from("tasks").select("status").eq("id", cardId).maybeSingle();
  const moved = await supabase
    .from("tasks")
    .update({
      board_column_id: toColumnId,
      ...(status && { status, completed_at: status === "done" ? new Date().toISOString() : null }),
    })
    .eq("id", cardId)
    .select("id");

  if (moved.error || !moved.data?.length) {
    return { error: "Du har inte behörighet att flytta det här kortet." };
  }

  const results = await Promise.all(
    orderedIds.map((id, i) => supabase.from("tasks").update({ sort_order: i }).eq("id", id)),
  );
  if (results.some((r) => r.error)) return { error: "Ordningen kunde inte sparas." };
  if (status === "done" && before?.status !== "done") await suggestTimeOnDone(cardId);

  revalidatePath("/braden");
  revalidatePath("/projekt", "layout");
  return {};
}

/** Skapar ett nytt kort längst ner i en kolumn. */
export async function createCard(
  columnId: string,
  title: string,
  extra: { assignee_id?: string | null; estimate_hours?: number | null } = {},
): Promise<Result & { id?: string; key?: string | null }> {
  const clean = title.trim();
  if (!clean) return { error: "Skriv en titel." };
  if (!isSupabaseConfigured) return { id: `demo-${crypto.randomUUID()}`, key: null };

  const { supabase, user } = await requireUser();
  const { data: column } = await supabase
    .from("board_columns")
    .select("task_status, boards(project_id)")
    .eq("id", columnId)
    .single();
  if (!column) return { error: "Kolumnen finns inte." };

  const projectId = (column.boards as unknown as { project_id: string | null } | null)?.project_id ?? null;
  // Nya ärenden hamnar i pågående sprint – annars i den förberedda
  const { data: sprints } = projectId
    ? await supabase.from("sprints").select("id, status").eq("project_id", projectId).in("status", ["active", "planned"]).order("starts_on", { ascending: true, nullsFirst: false })
    : { data: null };
  const sprint = sprints?.find((s) => s.status === "active") ?? sprints?.[0] ?? null;
  const { count } = await supabase
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("board_column_id", columnId);

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      title: clean,
      board_column_id: columnId,
      project_id: projectId,
      sprint_id: sprint?.id ?? null, // nya ärenden på brädet hamnar i sprinten som visas
      status: column.task_status ?? "todo",
      assignee_id: extra.assignee_id === undefined ? user.id : extra.assignee_id,
      estimate_hours: extra.estimate_hours ?? null,
      sort_order: count ?? 0,
    })
    .select("id, number, projects(code)")
    .single();

  if (error) return { error: "Kortet kunde inte sparas." };
  sendEmailsSoon();
  revalidatePath("/braden");
  revalidatePath("/projekt", "layout");
  const code = (data.projects as unknown as { code: string | null } | null)?.code;
  return { id: data.id, key: code && data.number ? `${code}-${data.number}` : null };
}
