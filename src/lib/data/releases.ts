import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getBoardView } from "./projects";
import type { Task } from "@/lib/types";
import { demoReleaseNotes } from "@/lib/releaseNotes";
import { codeStatus, type CodeStatus } from "@/lib/gitStatus";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "@/lib/supabase/fetchAll";

export type ReleaseStatus = "unreleased" | "released" | "archived";

/** Ett ärende som visas i en release. */
export type ReleaseTask = {
  id: string;
  key: string | null; // "HIL-3" eller Jira-nyckel
  title: string;
  status: Task["status"];
  /** Var ändringen ligger enligt GitHub (null = inget kopplat) */
  code?: CodeStatus | null;
};

export type Release = {
  id: string;
  project_id: string;
  name: string;
  description: string | null;
  notes: string | null;
  /** Release notes skrivna av Claude och inte ändrade av någon än (skrivs om när ärendena ändras) */
  notes_auto: boolean;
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
  if (!isSupabaseConfigured) {
    const { cards } = await getBoardView(projectId);
    return cards.map((c, i) => ({ id: c.id, key: c.key, title: c.title, status: c.status, code: DEMO_CODE[i % DEMO_CODE.length], release_id: demoReleaseOf(projectId, i) }));
  }
  const supabase = await createClient();
  // Ärendena och deras kodläge (GitHub) hämtas samtidigt
  const [{ data, error }, code] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("tasks")
        .select("id, number, title, status, release_id, jira_issue_key, projects(code)")
        .eq("project_id", projectId)
        .is("parent_id", null)
        .order("number", { ascending: true })
        .order("id")
        .range(from, to),
    ),
    codeForProject(supabase, projectId),
  ]);
  if (error) {
    console.error("getReleaseTasks:", error.message);
    return [];
  }
  const rows = data as unknown as TaskRow[];
  return rows.map((t) => ({
    id: t.id,
    key: keyOf(t),
    title: t.title,
    status: t.status,
    code: code.get(t.id) ?? null,
    release_id: t.release_id,
  }));
}

/** Kodläget för alla ärenden hos kunden, i en fråga (utan att först behöva ärendenas id). */
async function codeForProject(db: SupabaseClient, projectId: string): Promise<Map<string, CodeStatus>> {
  const { data } = await fetchAll((from, to) =>
    db.from("task_git_links").select("task_id, kind, state, environment, tasks!inner(project_id)").eq("tasks.project_id", projectId).order("id").range(from, to),
  );
  return toCodeMap((data ?? []) as GitRow[]);
}

type GitRow = { task_id: string; kind: "branch" | "pull_request" | "commit"; state: "open" | "merged" | "closed" | null; environment: "staging" | "production" | null };

function toCodeMap(rows: GitRow[]) {
  const out = new Map<string, CodeStatus>();
  const byTask = new Map<string, GitRow[]>();
  for (const l of rows) byTask.set(l.task_id, [...(byTask.get(l.task_id) ?? []), l]);
  for (const [id, links] of byTask) {
    const s = codeStatus(links);
    if (s) out.set(id, s);
  }
  return out;
}


/**
 * Projektets releaser med sina ärenden och hur många som är klara. Demoläge: [].
 * Skicka in `tasks` från getReleaseTasks om du redan hämtat dem, så görs bara en fråga till.
 */
export async function getReleases(projectId: string, tasks?: ReleaseTaskOption[] | Promise<ReleaseTaskOption[]>): Promise<Release[]> {
  if (!isSupabaseConfigured) {
    const list = await (tasks ?? getReleaseTasks(projectId));
    const defs = DEMO_RELEASES[projectId] ?? [];
    return defs
      .map((d) => {
        const included = list.filter((t) => t.release_id === d.id).map((t) => ({ id: t.id, key: t.key, title: t.title, status: t.status, code: t.code }));
        // Demoläge: som om Claude redan skrivit texten utifrån ärendena
        const notes = included.length ? demoReleaseNotes(included.map((t) => t.title)) : null;
        return { ...d, project_id: projectId, notes, notes_auto: Boolean(notes), created_at: "2026-11-01T09:00:00Z", tasks: included, total: included.length, done: included.filter((t) => t.status === "done").length };
      })
      .sort(sortReleases);
  }
  const supabase = await createClient();
  const [{ data, error }, list] = await Promise.all([
    supabase
      .from("releases")
      // "*" så att sidan fungerar även innan kolumnen notes_auto finns
      .select("*")
      .eq("project_id", projectId),
    tasks ? Promise.resolve(tasks) : getReleaseTasks(projectId),
  ]);
  if (error) {
    console.error("getReleases:", error.message);
    return [];
  }

  return (data as Omit<Release, "tasks" | "done" | "total">[])
    .map((r) => {
      const included = list.filter((t) => t.release_id === r.id).map((t) => ({ id: t.id, key: t.key, title: t.title, status: t.status, code: t.code }));
      return {
        ...r,
        notes_auto: Boolean((r as { notes_auto?: boolean }).notes_auto),
        tasks: included,
        total: included.length,
        done: included.filter((t) => t.status === "done").length,
      };
    })
    .sort(sortReleases);
}

// Exempeldata (demoläge): vilka ärenden (efter plats på brädet) som hör till vilken release
type DemoRelease = Pick<Release, "id" | "name" | "description" | "start_date" | "release_date" | "status" | "released_at">;
const DEMO_RELEASES: Record<string, DemoRelease[]> = {
  webb: [
    { id: "webb-r1", name: "Lansering 1.0", description: "Ny startsida, navigation och serverbyte.", start_date: "2026-11-16", release_date: "2026-12-14", status: "unreleased", released_at: null },
    { id: "webb-r0", name: "Beta för kunden", description: "Första testversionen för granskning.", start_date: "2026-11-02", release_date: "2026-11-13", status: "released", released_at: "2026-11-13T15:00:00Z" },
  ],
  app: [{ id: "app-r1", name: "Version 0.9 – testflight", description: "Bokning och betalning för testgrupp.", start_date: "2026-12-01", release_date: "2026-12-20", status: "unreleased", released_at: null }],
};
const DEMO_RELEASE_TASKS: Record<string, Record<number, string>> = {
  webb: { 0: "webb-r1", 2: "webb-r1", 3: "webb-r1", 4: "webb-r1", 5: "webb-r1", 6: "webb-r0", 7: "webb-r0" },
  app: { 1: "app-r1", 3: "app-r1" },
};
const demoReleaseOf = (projectId: string, index: number) => DEMO_RELEASE_TASKS[projectId]?.[index] ?? null;
const DEMO_CODE: (CodeStatus | null)[] = ["production", "staging", "review", null, "dev", "staging", "production", null];

