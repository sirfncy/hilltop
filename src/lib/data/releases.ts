import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Task } from "@/lib/types";

export type ReleaseStatus = "unreleased" | "released" | "archived";

/** Ett ärende som visas i en release. */
export type ReleaseTask = {
  id: string;
  key: string | null; // "HIL-3" eller Jira-nyckel
  title: string;
  status: Task["status"];
};

export type Release = {
  id: string;
  project_id: string;
  name: string;
  description: string | null;
  notes: string | null;
  start_date: string | null; // YYYY-MM-DD
  release_date: string | null; // YYYY-MM-DD
  status: ReleaseStatus;
  released_at: string | null;
  created_at: string;
  tasks: ReleaseTask[];
  done: number;
  total: number;
};

/** Projektets ärenden (utan deluppgifter), med vilken release de ligger i. Används av väljaren i Releases. */
export type ReleaseTaskOption = ReleaseTask & { release_id: string | null };

type TaskRow = {
  id: string;
  number: number | null;
  title: string;
  status: Task["status"];
  release_id: string | null;
  jira_issue_key: string | null;
  projects: { code: string | null } | null;
};

const keyOf = (t: TaskRow) => t.jira_issue_key ?? (t.projects?.code && t.number ? `${t.projects.code}-${t.number}` : null);

/** Ej släppta först (närmast datum överst), sedan släppta (senast överst), arkiverade sist. */
function sortReleases(a: Release, b: Release) {
  const rank = { unreleased: 0, released: 1, archived: 2 } as const;
  if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
  if (a.status === "unreleased") {
    if (a.release_date !== b.release_date) {
      if (!a.release_date) return 1;
      if (!b.release_date) return -1;
      return a.release_date.localeCompare(b.release_date);
    }
    return a.created_at.localeCompare(b.created_at);
  }
  return (b.released_at ?? b.created_at).localeCompare(a.released_at ?? a.created_at);
}

/** Alla ärenden i projektet (inte deluppgifter), med release_id. Demoläge: []. */
export async function getReleaseTasks(projectId: string): Promise<ReleaseTaskOption[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select("id, number, title, status, release_id, jira_issue_key, projects(code)")
    .eq("project_id", projectId)
    .is("parent_id", null)
    .order("number", { ascending: true });
  if (error) {
    console.error("getReleaseTasks:", error.message);
    return [];
  }
  return (data as unknown as TaskRow[]).map((t) => ({
    id: t.id,
    key: keyOf(t),
    title: t.title,
    status: t.status,
    release_id: t.release_id,
  }));
}

/**
 * Projektets releaser med sina ärenden och hur många som är klara. Demoläge: [].
 * Skicka in `tasks` från getReleaseTasks om du redan hämtat dem, så görs bara en fråga till.
 */
export async function getReleases(projectId: string, tasks?: ReleaseTaskOption[]): Promise<Release[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const [{ data, error }, list] = await Promise.all([
    supabase
      .from("releases")
      .select("id, project_id, name, description, notes, start_date, release_date, status, released_at, created_at")
      .eq("project_id", projectId),
    tasks ? Promise.resolve(tasks) : getReleaseTasks(projectId),
  ]);
  if (error) {
    console.error("getReleases:", error.message);
    return [];
  }

  return (data as Omit<Release, "tasks" | "done" | "total">[])
    .map((r) => {
      const included = list.filter((t) => t.release_id === r.id).map((t) => ({ id: t.id, key: t.key, title: t.title, status: t.status }));
      return {
        ...r,
        tasks: included,
        total: included.length,
        done: included.filter((t) => t.status === "done").length,
      };
    })
    .sort(sortReleases);
}
