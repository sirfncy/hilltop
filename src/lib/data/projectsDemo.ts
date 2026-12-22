import type { BoardCard, BoardView, Epic, ProjectTask, Sprint, Task } from "@/lib/types";
import { DEMO_PEOPLE } from "./people";
import { demoSupportCards } from "./supportDemo";

/** Exempelkunderna som visas i demoläget, innan Supabase är kopplat. */
const DEMO_COLUMNS = [
  { name: "Att göra", task_status: "todo" },
  { name: "Pågår", task_status: "in_progress" },
  { name: "Granskning", task_status: "in_progress" },
  { name: "Klart", task_status: "done" },
] as const;

type DemoTask = ProjectTask & {
  column: number;
  /** Löpande kund: ligger i backloggen */
  backlog?: boolean;
  estimate_hours?: number;
  priority?: BoardCard["priority"];
  epic?: string;
  spent?: number;
  subs?: [done: number, total: number];
  comments?: number;
  sprint?: boolean;
  /** Timmar sedan tilldelad person senast öppnade ärendet (visas som "sedd av") */
  seenHoursAgo?: number;
  /** Estimatet kom från Claude */
  aiEstimate?: boolean;
};

function demoProject(
  id: string,
  name: string,
  code: string,
  tasks: Omit<DemoTask, "id" | "key" | "status">[],
  extra: { status?: "aktivt" | "pausat"; epics?: [name: string, color: string][]; mode?: "sprint" | "continuous"; rate?: number | null; budget?: number | null } = {},
) {
  const list = tasks.map((t, i) => ({
    ...t,
    id: `${id}-${i + 1}`,
    key: `${code}-${i + 1}`,
    status: DEMO_COLUMNS[t.column].task_status as Task["status"],
  }));
  return {
    id,
    name,
    code,
    status: (extra.status ?? "aktivt") as "aktivt" | "pausat",
    mode: extra.mode ?? ("sprint" as const),
    rate: extra.rate === undefined ? 1100 : extra.rate,
    budget: extra.budget ?? null,
    epics: (extra.epics ?? []).map(([n, color], i): Epic => ({ id: `${id}-epic${i}`, project_id: id, name: n, color })),
    task_count: list.length,
    open_count: list.filter((t) => t.status !== "done").length,
    tasks: list,
  };
}

const t = (title: string, column: number, extra: Partial<DemoTask> = {}) => ({
  title,
  column,
  assignee_name: null,
  due_date: null,
  ...extra,
});

const DEMO_SPRINT: Sprint = { id: "demo-sprint", name: "Sprint 12", starts_on: "2026-12-01", ends_on: "2026-12-14" };

export const DEMO_PROJECTS = [
  demoProject("internt", "Internt", "INT", [
    t("Uppdatera personalhandboken", 0, { assignee_name: "Anna Berg", estimate_hours: 3, epic: "Företagskultur" }),
    t("Kolla över supportflödet", 0, { assignee_name: "Erik Lund", estimate_hours: 2, priority: "high", epic: "Drift" }),
    t("Boka julbordet", 0, { assignee_name: "Maja Ek", due_date: "2026-12-12", estimate_hours: 1, epic: "Företagskultur" }),
    t("Säljarbete Q1", 1, { assignee_name: "Sara Holm", estimate_hours: 12, spent: 4.5, subs: [1, 3], epic: "Försäljning" }),
    t("Uppföljning av årsmålen", 2, { assignee_name: "Omar Khan", estimate_hours: 4, spent: 3, comments: 2, epic: "Försäljning" }),
    t("Byta kontorsrouter", 3, { assignee_name: "Erik Lund", estimate_hours: 1, spent: 1.5, epic: "Drift" }),
    t("Skapa fakturor november", 3, { assignee_name: "Sara Holm", estimate_hours: 3, spent: 2.5, epic: "Drift" }),
    t("Ny introduktion för nyanställda", 0, { estimate_hours: 6, epic: "Företagskultur", backlog: true }),
    t("Byta bokföringssystem", 0, { estimate_hours: 16, epic: "Drift", backlog: true }),
  ], { mode: "continuous", rate: null, epics: [["Företagskultur", "violet"], ["Drift", "blue"], ["Försäljning", "green"]] }),
  demoProject("webb", "Kund AB", "WEB", [
    t("Förbered kundgenomgång", 0, { due_date: "2026-12-11", assignee_name: "Omar Khan", priority: "high", estimate_hours: 2, sprint: true }),
    t("Formulär för offertförfrågan", 0, { assignee_name: "Erik Lund", estimate_hours: 6, aiEstimate: true, epic: "Konvertering", sprint: true }),
    t("Startsida – wireframes", 1, { assignee_name: "Anna Berg", estimate_hours: 8, spent: 5, subs: [2, 4], comments: 3, priority: "high", epic: "Design", sprint: true, seenHoursAgo: 2 }),
    t("Responsiv navigation", 1, { assignee_name: "Erik Lund", estimate_hours: 10, spent: 6.5, subs: [1, 2], epic: "Utveckling", sprint: true }),
    t("Film: uppdateringar", 2, { assignee_name: "Erik Lund", estimate_hours: 2, spent: 2, comments: 1, epic: "Innehåll", sprint: true }),
    t("Bildformat i hero", 2, { assignee_name: "Anna Berg", estimate_hours: 3, spent: 2.5, epic: "Design", sprint: true }),
    t("Byta server", 3, { assignee_name: "Erik Lund", estimate_hours: 5, spent: 5.5, epic: "Utveckling", sprint: true }),
    t("Sitemap och 301-omdirigeringar", 3, { assignee_name: "Sara Holm", estimate_hours: 4, spent: 3, epic: "Utveckling", sprint: true }),
    t("Tillgänglighetsgranskning", 0, { estimate_hours: 6, priority: "low", epic: "Design" }),
    t("Cookiebanner enligt GDPR", 0, { estimate_hours: 3, aiEstimate: true, priority: "low", epic: "Utveckling" }),
  ], { epics: [["Design", "violet"], ["Utveckling", "blue"], ["Innehåll", "orange"], ["Konvertering", "green"]], budget: 180000 }),
  demoProject("app", "Fjällstugan", "APP", [
    t("Onboarding-flöde i Figma", 3, { assignee_name: "Anna Berg", estimate_hours: 12, spent: 11, comments: 4, epic: "Design", sprint: true }),
    t("Bokningskalender", 1, { assignee_name: "Erik Lund", estimate_hours: 20, spent: 9, subs: [2, 5], priority: "high", epic: "Utveckling", sprint: true, seenHoursAgo: 20 }),
    t("Pushnotiser vid bokning", 0, { assignee_name: "Erik Lund", estimate_hours: 8, epic: "Utveckling", sprint: true }),
    t("Betalning med Swish", 2, { assignee_name: "Omar Khan", estimate_hours: 10, spent: 8, comments: 2, priority: "high", epic: "Utveckling", sprint: true }),
    t("Texter till apphandlarna", 0, { assignee_name: "Maja Ek", estimate_hours: 3, due_date: "2026-12-18", epic: "Innehåll", sprint: true }),
    t("Användartester med 5 gäster", 0, { estimate_hours: 6, epic: "Design" }),
  ], { epics: [["Design", "violet"], ["Utveckling", "blue"], ["Innehåll", "orange"]] }),
  demoProject("bank", "Nordbanken", "NOR", [
    t("Sökfunktion över dokument", 1, { assignee_name: "Sara Holm", estimate_hours: 16, spent: 7, subs: [1, 3], epic: "Sök" }),
    t("Behörighetsmodell", 2, { assignee_name: "Omar Khan", estimate_hours: 8, spent: 7.5, comments: 5, priority: "high", epic: "Säkerhet" }),
    t("Migrera gamla nyheter", 0, { assignee_name: "Maja Ek", estimate_hours: 14, epic: "Innehåll" }),
    t("Penetrationstest – åtgärdslista", 0, { assignee_name: "Erik Lund", estimate_hours: 6, due_date: "2026-12-16", priority: "high", epic: "Säkerhet" }),
    t("Startsida för chefer", 3, { assignee_name: "Anna Berg", estimate_hours: 9, spent: 10, epic: "Innehåll" }),
  ], { epics: [["Sök", "blue"], ["Säkerhet", "red"], ["Innehåll", "orange"]] }),
  demoProject("brand", "Lindgrens", "LIN", [
    t("Logotypförslag, runda 2", 1, { assignee_name: "Anna Berg", estimate_hours: 10, spent: 6, comments: 3, priority: "high" }),
    t("Färgpalett och typsnitt", 3, { assignee_name: "Anna Berg", estimate_hours: 6, spent: 6 }),
    t("Grafisk profil – PDF", 0, { assignee_name: "Maja Ek", estimate_hours: 8 }),
    t("Mallar för sociala medier", 0, { estimate_hours: 5, priority: "low" }),
  ], { epics: [] }),
  demoProject("arkiv", "Strandhotellet", "STR", [
    t("Arkivera bilder", 3, { assignee_name: "Maja Ek", estimate_hours: 2, spent: 2 }),
    t("Stänga ner domänen", 0, { estimate_hours: 1 }),
  ], { status: "pausat", mode: "continuous", rate: null }),
];

/** projectId null = alla kunders ärenden (Mitt arbete). all: ta med backloggen, som i kundens listor. */
export function demoBoardView(projectId: string | null, all = false): BoardView {
  const projects = DEMO_PROJECTS.filter((p) => !projectId || p.id === projectId);
  const cards: BoardCard[] = projects.flatMap((p) =>
    p.tasks.map((task, i) => {
      const epic = p.epics.find((e) => e.name === task.epic);
      return {
        id: task.id,
        key: task.key,
        title: task.title,
        project_id: p.id,
        board_column_id: `${p.id}-col${task.column}`,
        sort_order: i,
        list_order: i + 1,
        in_backlog: Boolean(task.backlog) && p.mode === "continuous",
        status: task.status,
        source: "manual" as const,
        estimate_hours: task.estimate_hours ?? null,
        due_date: task.due_date,
        assignee_id: DEMO_PEOPLE.find((person) => person.full_name === task.assignee_name)?.id ?? null,
        assignee_name: task.assignee_name,
        epic_id: epic?.id ?? null,
        epic_name: epic?.name ?? null,
        assignee_seen_at: task.seenHoursAgo != null ? new Date(Date.now() - task.seenHoursAgo * 3600 * 1000).toISOString() : null,
        time_spent: task.spent ?? 0,
        sprint_id: task.sprint && p.mode === "sprint" ? DEMO_SPRINT.id : null,
        priority: task.priority ?? ("medium" as const),
        ai_generated: false,
        estimate_by_ai: Boolean(task.aiEstimate),
        subtasks: task.subs ? { total: task.subs[1], done: task.subs[0], hours: task.subs[1] } : { total: 0, done: 0, hours: 0 },
        created_at: `2026-11-${String(10 + i).padStart(2, "0")}T09:00:00Z`,
        comment_count: task.comments ?? 0,
      };
    }),
  );
  // Öppna supportärenden ligger på brädet precis som i riktiga projekt
  for (const p of projects) {
    for (const s of demoSupportCards(p.id)) if (s.status !== "done") cards.unshift({ ...s, sprint_id: p.mode === "sprint" ? DEMO_SPRINT.id : null });
  }
  // Brädet visar inte backloggen (projektets lista visar allt)
  if (!all) cards.splice(0, cards.length, ...cards.filter((c) => !c.in_backlog));
  const single = projectId ? projects[0] : null;
  const hasSprint = Boolean(single && single.mode === "sprint" && single.tasks.some((x) => x.sprint));
  return {
    columns: DEMO_COLUMNS.map((c, i) => ({ id: `${projectId}-col${i}`, name: c.name, task_status: c.task_status })),
    cards,
    epics: projects.flatMap((p) => p.epics),
    activeSprint: hasSprint ? DEMO_SPRINT : null,
    sprintCount: hasSprint ? 12 : 0,
    onBoardIds: cards.filter((c) => !c.in_backlog).map((c) => c.id),
  };
}

/** Demo: Kund AB och Fjällstugan visas som stjärnmarkerade i sidomenyn. */
export const DEMO_STARRED = ["webb", "app"];
