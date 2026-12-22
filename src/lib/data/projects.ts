import { cache } from "react";
import { createClient, getAuth } from "@/lib/supabase/server";
import { projectMoney } from "@/lib/data/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { dayRangeUtc, todayInTz } from "@/lib/timezone";
import { getTimeZone } from "@/lib/timezone-server";
import { supportInfoFromRow } from "@/lib/support";
import type { BoardView, Project, ProjectSummary } from "@/lib/types";
import { columnsOf, isOnBoard, timeTotals, toCard } from "./cards";
import { toSprint } from "./projectExtras";
import { projectRow, projectTasks, type ProjectTaskRow } from "./projectRow";
import { DEMO_PROJECTS, DEMO_STARRED, demoBoardView } from "./projectsDemo";

/**
 * Alla projekt med antal tasks. Pausade projekt syns ingenstans utom i projektlistan
 * (includePaused), där de är tydligt markerade.
 * Tar en boolean (inte ett options-objekt) så att React cache() kan memoisera per
 * request – sidomenyn och själva sidan efterfrågar ofta samma lista.
 */
export const getProjects = cache(async (includePaused = false): Promise<ProjectSummary[]> => {
  if (!isSupabaseConfigured) {
    return DEMO_PROJECTS.filter((p) => includePaused || (p.status as ProjectSummary["status"]) !== "pausat").map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      status: p.status,
      support_enabled: true,
    }));
  }

  const supabase = await createClient();
  let query = supabase.from("projects").select("id, name, code, status, icon_url, support_enabled").order("name", { ascending: true });
  if (!includePaused) query = query.neq("status", "pausat");
  const { data, error } = await query;

  if (error) {
    // Hellre felsidan (med "Försök igen") än en tom lista som ser ut som att inga kunder finns
    console.error("getProjects:", error.message);
    throw new Error("Kunderna kunde inte hämtas.");
  }
  // Bara det listor och menyer visar – inga ärenden eller medlemmar (frågan körs på nästan varje sida)
  return data as ProjectSummary[];
});

/** Ett projekt med inställningar. Tasks hämtas med getBoardView(projektId). */
export async function getProject(id: string): Promise<Project | null> {
  if (!isSupabaseConfigured) {
    const p = DEMO_PROJECTS.find((d) => d.id === id);
    return p
      ? {
          id: p.id,
          name: p.name,
          code: p.code,
          status: p.status,
          billable: p.rate !== null,
          support_enabled: true,
          owner_id: null,
          project_manager_id: null,
          work_mode: p.mode,
          drive_folder_id: null,
          drive_folder_name: null,
          hourly_rate: p.rate,
          budget: p.budget ?? null,
        }
      : null;
  }

  const supabase = await createClient();
  const [row, money] = await Promise.all([projectRow(id), projectMoney(supabase, [id])]);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    icon_url: row.icon_url,
    status: row.status,
    billable: row.billable,
    support_enabled: row.support_enabled,
    owner_id: row.owner_id,
    project_manager_id: row.project_manager_id,
    work_mode: row.work_mode,
    drive_folder_id: row.drive_folder_id,
    drive_folder_name: row.drive_folder_name,
    hourly_rate: money.get(id)?.hourly_rate ?? null,
    budget: money.get(id)?.budget ?? null,
  };
}

/**
 * Kundens bräde och alla dess ärenden. `onBoardIds` är de som ligger på brädet just nu – resten är i
 * backloggen, i en annan sprint eller avslutade.
 */
export async function getBoardView(projectId: string): Promise<BoardView> {
  if (!isSupabaseConfigured) return demoBoardView(projectId, true);
  const [supabase, project, all, tz] = await Promise.all([createClient(), projectRow(projectId), projectTasks(projectId), getTimeZone()]);
  const tasks = all.filter((t) => t.board_column_id);
  const hours = await timeTotals(supabase, tasks);

  const sprints = project?.sprints ?? [];
  const first = (status: string) => {
    const s = sprints.find((sp) => sp.status === status);
    return s ? toSprint(s) : null;
  };
  // Löpande bräden rensas från Klart vid midnatt (din tidszon): det som blev klart före i dag syns inte längre
  const startOfToday = Date.parse(dayRangeUtc(todayInTz(tz), tz).from);
  const cleared = (t: ProjectTaskRow) =>
    project?.work_mode === "continuous" && t.status === "done" && t.completed_at != null && Date.parse(t.completed_at) < startOfToday;

  return {
    columns: columnsOf(project?.boards),
    cards: tasks.map((t) => ({
      ...toCard(t, project?.code, hours),
      in_backlog: t.in_backlog,
      created_at: t.created_at,
      comment_count: t.comments[0]?.count ?? 0,
      support: supportInfoFromRow(t),
    })),
    epics: project?.epics ?? [],
    activeSprint: first("active"),
    // Förberedd sprint som ligger först – öppnas i Konfigurera sprint (syns inte på brädet förrän den startas)
    plannedSprint: first("planned"),
    sprintCount: sprints.length,
    onBoardIds: tasks.filter((t) => isOnBoard(t, project?.work_mode) && !cleared(t)).map((t) => t.id),
  };
}

/** Projekten du har stjärnmarkerat (för sidomenyn). Pausade syns inte. */
export async function getStarredProjects(): Promise<Pick<ProjectSummary, "id" | "name" | "icon_url">[]> {
  if (!isSupabaseConfigured) {
    return DEMO_PROJECTS.filter((p) => DEMO_STARRED.includes(p.id)).map((p) => ({ id: p.id, name: p.name, icon_url: null }));
  }
  const supabase = await createClient();
  const auth = await getAuth();
  if (!auth.user) return [];
  const { data } = await supabase
    .from("project_stars")
    .select("projects!inner(id, name, icon_url, status)")
    .eq("user_id", auth.user.id);
  type Row = { projects: { id: string; name: string; icon_url: string | null; status: string } | null };
  return ((data ?? []) as unknown as Row[])
    .map((r) => r.projects)
    .filter((p): p is NonNullable<Row["projects"]> => Boolean(p) && p!.status !== "pausat")
    .map((p) => ({ id: p.id, name: p.name, icon_url: p.icon_url }))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

/** Har du stjärnmarkerat projektet? */
export async function isProjectStarred(projectId: string): Promise<boolean> {
  if (!isSupabaseConfigured) return DEMO_STARRED.includes(projectId);
  const [project, auth] = await Promise.all([projectRow(projectId), getAuth()]);
  return Boolean(project?.project_stars.some((s) => s.user_id === auth.user?.id));
}
