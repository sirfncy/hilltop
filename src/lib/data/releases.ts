import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Task } from "@/lib/types";
import { demoReleaseNotes } from "@/lib/releaseNotes";
import { codeStatus, type CodeStatus } from "@/lib/gitStatus";
import { taskKey } from "./cards";
import { projectRow, projectTasks } from "./projectRow";
import { demoBoardView } from "./projectsDemo";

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

/** Alla ärenden i projektet (inte deluppgifter), med release_id och var koden ligger. */
export async function getReleaseTasks(projectId: string): Promise<ReleaseTaskOption[]> {
  if (!isSupabaseConfigured) {
    const { cards } = demoBoardView(projectId);
    return cards.map((c, i) => ({ id: c.id, key: c.key, title: c.title, status: c.status, code: DEMO_CODE[i % DEMO_CODE.length], release_id: demoReleaseOf(projectId, i) }));
  }
  const [project, tasks] = await Promise.all([projectRow(projectId), projectTasks(projectId)]);
  return [...tasks]
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
    .map((t) => ({ id: t.id, key: taskKey(t, project?.code), title: t.title, status: t.status, code: codeStatus(t.git), release_id: t.release_id }));
}

/** Projektets releaser med sina ärenden och hur många som är klara. */
export async function getReleases(projectId: string): Promise<Release[]> {
  const all = await getReleaseTasks(projectId);
  const withTasks = (r: Omit<Release, "tasks" | "done" | "total">): Release => {
    const tasks = all.filter((t) => t.release_id === r.id);
    return { ...r, tasks, total: tasks.length, done: tasks.filter((t) => t.status === "done").length };
  };
  if (!isSupabaseConfigured) {
    return (DEMO_RELEASES[projectId] ?? [])
      .map((d) => withTasks({ ...d, project_id: projectId, notes: null, notes_auto: false, created_at: "2026-11-01T09:00:00Z" }))
      // Som om Claude redan skrivit texten utifrån ärendena
      .map((r) => (r.total ? { ...r, notes: demoReleaseNotes(r.tasks.map((t) => t.title)), notes_auto: true } : r))
      .sort(sortReleases);
  }
  return ((await projectRow(projectId))?.releases ?? []).map(withTasks).sort(sortReleases);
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

