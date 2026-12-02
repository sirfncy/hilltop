import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Person, Priority, Sprint, Task } from "@/lib/types";

export type PlanTask = {
  id: string;
  key: string | null;
  title: string;
  status: Task["status"];
  priority: Priority;
  assignee_id: string | null;
  estimate_hours: number | null;
  sprint_id: string | null;
};

export type SprintPlan = {
  active: Sprint | null;
  planned: Sprint | null;
  /** Ärenden i pågående sprint, nästa sprint och backloggen (inga deluppgifter, inget klart) */
  activeTasks: PlanTask[];
  plannedTasks: PlanTask[];
  backlog: PlanTask[];
};

const EMPTY: SprintPlan = { active: null, planned: null, activeTasks: [], plannedTasks: [], backlog: [] };

/** Underlag för att planera nästa sprint i ett projekt. */
export async function getSprintPlan(projectId: string): Promise<SprintPlan> {
  if (!isSupabaseConfigured) return EMPTY;
  const supabase = await createClient();
  const [{ data: sprints }, { data: tasks }, { data: project }] = await Promise.all([
    supabase.from("sprints").select("id, name, starts_on, ends_on, status").eq("project_id", projectId).in("status", ["active", "planned"]),
    supabase
      .from("tasks")
      .select("id, number, title, status, priority, assignee_id, estimate_hours, sprint_id, sort_order")
      .eq("project_id", projectId)
      .is("parent_id", null)
      .neq("status", "done")
      .order("sort_order"),
    supabase.from("projects").select("code").eq("id", projectId).maybeSingle(),
  ]);
  const active = (sprints ?? []).find((s) => s.status === "active") ?? null;
  const planned = (sprints ?? []).find((s) => s.status === "planned") ?? null;
  const list: PlanTask[] = (tasks ?? []).map((t) => ({
    id: t.id,
    key: project?.code && t.number ? `${project.code}-${t.number}` : null,
    title: t.title,
    status: t.status,
    priority: (t.priority ?? "medium") as Priority,
    assignee_id: t.assignee_id,
    estimate_hours: t.estimate_hours == null ? null : Number(t.estimate_hours),
    sprint_id: t.sprint_id,
  }));
  const strip = (s: typeof active): Sprint | null => (s ? { id: s.id, name: s.name, starts_on: s.starts_on, ends_on: s.ends_on } : null);
  return {
    active: strip(active),
    planned: strip(planned),
    activeTasks: active ? list.filter((t) => t.sprint_id === active.id) : [],
    plannedTasks: planned ? list.filter((t) => t.sprint_id === planned.id) : [],
    backlog: list.filter((t) => !t.sprint_id || (t.sprint_id !== active?.id && t.sprint_id !== planned?.id)),
  };
}

export type ProjectMember = Person;

/** Projektets medlemmar och alla andra aktiva användare (som kan bjudas in). */
export async function getProjectMembers(projectId: string): Promise<{ members: ProjectMember[]; others: Person[] }> {
  if (!isSupabaseConfigured) return { members: [], others: [] };
  const supabase = await createClient();
  const [{ data: rows }, { data: people }] = await Promise.all([
    supabase.from("project_members").select("user_id").eq("project_id", projectId),
    supabase.from("profiles").select("id, full_name, email, avatar_url").eq("active", true).order("full_name"),
  ]);
  const ids = new Set((rows ?? []).map((r) => r.user_id));
  return {
    members: (people ?? []).filter((p) => ids.has(p.id)),
    others: (people ?? []).filter((p) => !ids.has(p.id)),
  };
}

export type ProjectDocument = { id: string; title: string; url: string; kind: "doc" | "sheet" | "slides" | "other"; created_at: string };

export async function getProjectDocuments(projectId: string): Promise<ProjectDocument[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_documents")
    .select("id, title, url, kind, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) console.error("getProjectDocuments:", error.message);
  return (data ?? []) as ProjectDocument[];
}

/** Kort info om ett ärende (för att öppna det från en notis-länk). */
export async function getTaskRef(id: string): Promise<(import("@/lib/types").TaskRef & { project_id: string | null }) | null> {
  if (!isSupabaseConfigured || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("tasks")
    .select("id, number, title, status, assignee_id, estimate_hours, project_id, projects(code)")
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const code = (data.projects as unknown as { code: string | null } | null)?.code;
  return {
    id: data.id,
    key: code && data.number ? `${code}-${data.number}` : null,
    title: data.title,
    status: data.status,
    assignee_id: data.assignee_id,
    estimate_hours: data.estimate_hours == null ? null : Number(data.estimate_hours),
    project_id: data.project_id,
  };
}
