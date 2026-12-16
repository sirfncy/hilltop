import type { BoardCard, Priority, SupportType, Task } from "@/lib/types";

/**
 * Exempelärenden för Support i demoläge (utan Supabase). Tiderna räknas från nu så att
 * dashboarden alltid visar en blandning: över tid, snart över tid, i fas och lösta.
 */
type Demo = {
  n: number;
  project: "webb" | "app" | "bank";
  title: string;
  type: SupportType;
  priority: Priority;
  status: Task["status"];
  /** Timmar sedan ärendet kom in */
  age: number;
  /** Timmar efter start som det påbörjades / löstes */
  started?: number;
  resolved?: number;
  assignee: string;
  reporter: string;
  comments?: number;
  /** Claudes motivering vid sorteringen */
  triage?: string;
};

const SLA: Record<Priority, number> = { high: 8, medium: 24, low: 72 };
const CODES = { webb: "WEB", app: "APP", bank: "NOR" } as const;
export const DEMO_SUPPORT_PROJECTS = { webb: "Kund AB", app: "Fjällstugan", bank: "Nordbanken" } as const;

const DEMO: Demo[] = [
  { n: 41, project: "webb", title: "Kassan visar fel totalsumma vid rabattkod", type: "bugg", priority: "high", status: "in_progress", age: 9, started: 1, assignee: "demo-erik", reporter: "Lina Kund", comments: 3, triage: "Kassan räknar fel – det påverkar köp, därför hög. Erik är frontend, jobbar redan med Kund AB och har mest tid kvar." },
  { n: 42, project: "bank", title: "Inloggningen med BankID hänger sig", type: "incident", priority: "high", status: "todo", age: 6.5, assignee: "demo-omar", reporter: "Per Nordin", comments: 1, triage: "Ingen kommer in – hög. BankID är en integration, så backend: Omar. Sara har supporten men är ledig idag." },
  { n: 43, project: "webb", title: "Ny medarbetare behöver konto i CMS:et", type: "atkomst", priority: "medium", status: "todo", age: 20, assignee: "demo-maja", reporter: "Lina Kund" },
  { n: 44, project: "app", title: "Byt bild på startsidan inför vintersäsongen", type: "andring", priority: "low", status: "todo", age: 30, assignee: "demo-anna", reporter: "Johan Fjäll", comments: 1 },
  { n: 45, project: "bank", title: "Hur exporterar vi nyhetsarkivet till PDF?", type: "fraga", priority: "low", status: "in_progress", age: 50, started: 4, assignee: "demo-sara", reporter: "Per Nordin", comments: 2 },
  { n: 46, project: "app", title: "Bokningsbekräftelsen kommer inte fram", type: "bugg", priority: "medium", status: "todo", age: 2, assignee: "demo-maja", reporter: "Johan Fjäll", triage: "Bokningar går igenom men mejlet uteblir – normal. Maja har supporten och tid över den här veckan." },
  { n: 37, project: "webb", title: "Kontaktformuläret skickar inga mejl", type: "bugg", priority: "high", status: "done", age: 70, started: 0.5, resolved: 5, assignee: "demo-erik", reporter: "Lina Kund", comments: 4 },
  { n: 38, project: "bank", title: "Lägg till ny kategori i dokumentarkivet", type: "andring", priority: "medium", status: "done", age: 120, started: 3, resolved: 20, assignee: "demo-sara", reporter: "Per Nordin", comments: 2 },
  { n: 39, project: "app", title: "Sajten var nere under natten", type: "incident", priority: "high", status: "done", age: 200, started: 0.2, resolved: 11, assignee: "demo-omar", reporter: "Johan Fjäll", comments: 6 },
  { n: 35, project: "webb", title: "Var ändrar vi öppettiderna?", type: "fraga", priority: "low", status: "done", age: 300, started: 2, resolved: 6, assignee: "demo-maja", reporter: "Lina Kund", comments: 1 },
  { n: 33, project: "bank", title: "Glömt lösenord-länken går ut för fort", type: "atkomst", priority: "medium", status: "done", age: 400, started: 6, resolved: 30, assignee: "demo-omar", reporter: "Per Nordin", comments: 3 },
  { n: 31, project: "app", title: "Felstavning i bokningssteg 2", type: "bugg", priority: "low", status: "done", age: 500, started: 10, resolved: 26, assignee: "demo-anna", reporter: "Johan Fjäll" },
];

const NAMES: Record<string, string> = {
  "demo-anna": "Anna Berg",
  "demo-erik": "Erik Lund",
  "demo-sara": "Sara Holm",
  "demo-omar": "Omar Khan",
  "demo-maja": "Maja Ek",
};

const COLUMN: Record<Task["status"], number> = { inbox: 0, todo: 0, in_progress: 1, done: 3 };

/** Demoärenden som kort (för Support-sidan och brädet). projectId = bara det projektets. */
export function demoSupportCards(projectId: string | null = null): (BoardCard & { project_name: string })[] {
  const now = Date.now();
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3600_000).toISOString();
  return DEMO.filter((d) => !projectId || d.project === projectId).map((d) => {
    const created = at(d.age);
    return {
      id: `support-${d.n}`,
      key: `${CODES[d.project]}-${d.n}`,
      title: d.title,
      project_id: d.project,
      project_name: DEMO_SUPPORT_PROJECTS[d.project],
      board_column_id: `${d.project}-col${COLUMN[d.status]}`,
      sort_order: -1,
      list_order: d.n,
      status: d.status,
      source: "manual",
      estimate_hours: null,
      due_date: null,
      assignee_id: d.assignee,
      assignee_name: NAMES[d.assignee] ?? null,
      epic_id: null,
      epic_name: null,
      assignee_seen_at: d.status === "todo" ? null : at(1),
      time_spent: d.status === "done" ? 1.5 : 0,
      sprint_id: d.project === "bank" ? null : "demo-sprint",
      priority: d.priority,
      ai_generated: false,
      subtasks: { total: 0, done: 0, hours: 0 },
      created_at: created,
      comment_count: d.comments ?? 0,
      support: {
        triage_note: d.triage ?? null,
        type: d.type,
        sla_due_at: at(d.age - SLA[d.priority]),
        first_response_at: d.started != null ? at(d.age - d.started) : null,
        started_at: d.started != null ? at(d.age - d.started) : null,
        resolved_at: d.resolved != null ? at(d.age - d.resolved) : null,
        reporter_id: null,
        reporter_name: d.reporter,
        reporter_is_customer: true,
        reporter_avatar: null,
        url: null,
      },
    };
  });
}
