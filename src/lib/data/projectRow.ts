import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetchAll";
import type { GitLink } from "@/lib/gitStatus";
import type { Epic, Project, Sprint, Subproject } from "@/lib/types";
import { CARD, type BoardRow, type CardRow } from "./cards";
import type { ProjectDocument } from "./projectExtras";
import type { Release } from "./releases";

/**
 * Kundsidans uppgifter, i två frågor: kunden med allt som hör till den, och kundens ärenden.
 * Sidans delar (getProject, getBoardView, getReleases …) läser alla härifrån. Behöver någon mer, lägg till det
 * här i stället för att ställa en egen fråga – varje extra fråga märks, mest när systemet varit stilla en stund.
 * cache() gör att det blir en hämtning per besök, hur många delar som än frågar.
 */
export type ProjectRow = Omit<Project, "hourly_rate" | "budget"> & {
  boards: BoardRow[];
  epics: Epic[];
  sprints: (Sprint & { status: "planned" | "active" | "closed"; closed_at: string | null })[];
  subprojects: Omit<Subproject, "hourly_rate" | "budget">[];
  project_members: { user_id: string }[];
  project_documents: ProjectDocument[];
  project_stars: { user_id: string }[];
  releases: Omit<Release, "tasks" | "done" | "total">[];
};

export const projectRow = cache(async (id: string): Promise<ProjectRow | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select(
      `id, name, code, icon_url, status, billable, support_enabled, owner_id, project_manager_id, work_mode, drive_folder_id, drive_folder_name,
      boards(board_columns(id, name, position, task_status)),
      epics(id, project_id, name, color),
      sprints(id, name, starts_on, ends_on, status, closed_at),
      subprojects(id, project_id, name, active),
      project_members(user_id),
      project_documents(id, title, url, kind, created_at),
      project_stars(user_id),
      releases(id, project_id, name, description, notes, notes_auto, start_date, release_date, status, released_at, created_at)`,
    )
    .eq("id", id)
    .order("name", { referencedTable: "epics" })
    .order("starts_on", { referencedTable: "sprints" })
    .order("started_at", { referencedTable: "sprints" })
    .is("subprojects.deleted_at", null)
    .order("name", { referencedTable: "subprojects" })
    .order("created_at", { referencedTable: "project_documents", ascending: false })
    .maybeSingle<ProjectRow>();
  // Hellre felsidan (med "Försök igen") än en kund som ser tom ut
  if (error) throw new Error(`projectRow: ${error.message}`);
  return data;
});

export type ProjectTaskRow = CardRow & {
  release_id: string | null;
  created_at: string;
  completed_at: string | null;
  comments: { count: number }[];
  git: Pick<GitLink, "kind" | "state" | "environment">[];
};

/** Kundens alla ärenden utom deluppgifterna, som följer med sitt ärende. */
export const projectTasks = cache(async (id: string): Promise<ProjectTaskRow[]> => {
  const supabase = await createClient();
  const { data, error } = await fetchAll((from, to) =>
    supabase
      .from("tasks")
      .select(
        `${CARD}, release_id, created_at, completed_at, created_by,
        is_support, support_type, support_url, sla_due_at, first_response_at, started_at, resolved_at,
        comments:task_comments(count),
        git:task_git_links(kind, state, environment)`,
      )
      .eq("project_id", id)
      .is("parent_id", null)
      .order("sort_order")
      .order("id")
      .range(from, to)
      .overrideTypes<ProjectTaskRow[], { merge: false }>(),
  );
  if (error) throw new Error(`projectTasks: ${error.message}`);
  return data;
});
