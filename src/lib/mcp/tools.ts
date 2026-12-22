import { safeFetch } from "@/lib/safeFetch";
import { CODE_STATUS_LABEL, codeStatus, type GitLink } from "@/lib/gitStatus";
import { appOriginForLinks } from "@/lib/appOrigin";
import { canSeeProject, canSeeTask, visibleTasks, TASK_COLUMNS, type McpContext, type TaskRow } from "./access";
import { clockInTz, dateInTz, dayRangeUtc, todayInTz, zonedToUtc } from "@/lib/timezone";
import { getGoogleAccessToken } from "@/lib/google";
import { revalidatePath } from "next/cache";
import { createClient as createUserClient } from "@/lib/supabase/server";
import { asUser } from "./asUser";
import { CUSTOMER_ASSIGNEE, CUSTOMER_NOTE_SHARE, CUSTOMER_PLANNING, CUSTOMER_SUPPORT_DELETE, mayAssign, noteHasProject } from "./customerGuard";
import { fetchAll } from "@/lib/supabase/fetchAll";
import { APP_ACTION_TOOLS } from "./appActions";
import { addProjectDocument, addProjectMember, planNextSprint, removeProjectMember, setTaskBacklog, setTaskSprint } from "@/lib/actions/projectExtras";
import { createSubproject, renameProject, updateProjectCode, updateProjectSettings, updateSubproject } from "@/app/(app)/kunder/actions";
import {
  addChecklistItem,
  createEpic,
  createSubtask,
  deleteChecklistItem,
  deleteTask,
  linkTasks,
  setTaskWatching,
  unlinkTasks,
  updateChecklistItem,
  updateEpic,
} from "@/lib/actions/tasks";
import { closeSprint, startSprint } from "@/lib/actions/sprints";
import { createRelease, markReleased, setTaskRelease, updateRelease } from "@/lib/actions/releases";
import { cancelAbsence, decideAbsence, requestAbsence } from "@/lib/actions/absence";
import { convertProspect, createProspect, saveContact } from "@/lib/actions/prospects";
import { deleteTimeEntry, updateTimeEntry } from "@/lib/actions/planner";
import { addBlock } from "@/lib/actions/allocation";
import { deleteNote, setNoteShared, updateNote } from "@/lib/actions/notes";
import { deleteInboxTodo, moveInboxTodo } from "@/lib/actions/inbox";
import { sendMeetingInvite } from "@/lib/actions/meetings";
import { inviteUser, setUserActive, setUserRole } from "@/lib/actions/users";
import { approveInvoices, createInvoices, markInvoicesSent } from "@/lib/actions/billing";
import type { EpicColor } from "@/lib/epicColors";
import type { AbsenceKind } from "@/lib/absence";
import type { ProspectStatus } from "@/lib/prospects";
import type { WorkRole } from "@/lib/types";


/**
 * Verktygen Claude får använda i Hilltop. Varje verktyg kontrollerar själv
 * att användaren får se/ändra det som berörs (se access.ts).
 */

export type ToolResult = { text: string; isError?: boolean };
type Args = Record<string, unknown>;

type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (ctx: McpContext, args: Args) => Promise<ToolResult>;
};

// ---------------------------------------------------------------------------
// Hjälpfunktioner
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^([A-Za-z][A-Za-z0-9]{1,9})-(\d{1,9})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const STATUS_LABEL: Record<string, string> = {
  inbox: "Inkorg",
  todo: "Att göra",
  in_progress: "Pågår",
  done: "Klart",
};

const STATUS_ALIASES: Record<string, string> = {
  todo: "todo",
  "att göra": "todo",
  "att gora": "todo",
  in_progress: "in_progress",
  "in progress": "in_progress",
  pågår: "in_progress",
  pagar: "in_progress",
  "pågående": "in_progress",
  done: "done",
  klart: "done",
  klar: "done",
};

const ok = (text: string, data?: unknown): ToolResult => ({
  text: data === undefined ? text : `${text}\n\n${JSON.stringify(data, null, 2)}`,
});
const fail = (text: string, data?: unknown): ToolResult => ({ ...ok(text, data), isError: true });

function str(v: unknown): string | undefined {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number") return String(v);
  return undefined;
}

/** Dagens datum i användarens tidszon (från profilen), YYYY-MM-DD. */
function todayFor(ctx: McpContext) {
  return todayInTz(ctx.timeZone);
}

type QuickTask = { id: string; title: string; done: boolean; description: string | null; estimate_hours: number | null; position: number };

/**
 * Mina snabbuppgifter (Mitt arbete): öppna och de som bockats av i dag. Klara från tidigare dagar
 * rensas vid midnatt, precis som i appen.
 */
async function quickTasks(ctx: McpContext): Promise<QuickTask[]> {
  const startOfToday = dayRangeUtc(todayFor(ctx), ctx.timeZone).from;
  await ctx.db.from("inbox_todos").delete().eq("user_id", ctx.userId).eq("done", true).lt("done_at", startOfToday);
  const { data, error } = await ctx.db
    .from("inbox_todos")
    .select("id, title, done, description, estimate_hours, position")
    .eq("user_id", ctx.userId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as QuickTask[];
}

function quickTaskOut(t: QuickTask) {
  return {
    id: t.id,
    title: t.title,
    done: t.done,
    ...(t.description ? { description: t.description } : {}),
    ...(t.estimate_hours != null ? { estimate_hours: Number(t.estimate_hours) } : {}),
  };
}

const dateIn = dateInTz;
const clockIn = clockInTz;

const PROSPECT_ORDER = ["ny", "kontaktad", "mote", "offert", "vunnen", "forlorad"];
const PROSPECT_LABEL: Record<string, string> = {
  ny: "Ny",
  kontaktad: "Kontaktad",
  mote: "Möte bokat",
  offert: "Offert skickad",
  vunnen: "Vunnen",
  forlorad: "Förlorad",
};

/** Mina möten i Google Kalender (om kontot är kopplat). Tom lista annars. */
async function calendarEvents(ctx: McpContext, fromIso: string, toIso: string) {
  try {
    const token = await getGoogleAccessToken(ctx.db as unknown as Parameters<typeof getGoogleAccessToken>[0], ctx.userId);
    if (!token) return [];
    const params = new URLSearchParams({ timeMin: fromIso, timeMax: toIso, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
    const res = await safeFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return [];
    type Ev = {
      summary?: string;
      status?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      hangoutLink?: string;
      location?: string;
      attendees?: { self?: boolean; responseStatus?: string; email?: string; displayName?: string }[];
    };
    const { items = [] } = (await res.json()) as { items?: Ev[] };
    return items
      .filter((e) => e.status !== "cancelled" && e.attendees?.find((a) => a.self)?.responseStatus !== "declined")
      .map((e) => ({
        title: e.summary ?? "(utan titel)",
        day: e.start?.dateTime ? dateIn(e.start.dateTime, ctx.timeZone) : (e.start?.date ?? null),
        time: e.start?.dateTime ? `${clockIn(e.start.dateTime, ctx.timeZone)}–${e.end?.dateTime ? clockIn(e.end.dateTime, ctx.timeZone) : ""}` : "heldag",
        meet: e.hangoutLink ?? undefined,
        location: e.location ?? undefined,
        attendees: (e.attendees ?? []).filter((a) => !a.self).length || undefined,
      }));
  } catch {
    return [];
  }
}

/** Anteckningar användaren får se (samma regel som notes_read): egna, där hen nämns, och delade i projekt hen har tillgång till. */
async function visibleNotes(ctx: McpContext, opts: { projectId?: string; query?: string; limit: number; full?: boolean }) {
  const parts = [`author_id.eq.${ctx.userId}`, `mentions.cs.{${ctx.userId}}`];
  if (ctx.isAdmin) parts.push("shared.eq.true");
  else {
    // Teamets delade anteckningar utan projekt är bara för personalen
    if (!ctx.isCustomer) parts.push("and(shared.eq.true,project_id.is.null)");
    if (ctx.memberProjectIds.length) parts.push(`and(shared.eq.true,project_id.in.(${ctx.memberProjectIds.join(",")}))`);
  }
  let q = ctx.db.from("notes").select("id, author_id, project_id, body, shared, updated_at").or(parts.join(",")).order("updated_at", { ascending: false }).limit(opts.limit);
  if (opts.projectId) q = q.eq("project_id", opts.projectId);
  if (opts.query) q = q.ilike("body", likeText(opts.query));
  const { data } = await q;
  const rows = data ?? [];
  const [people, projects] = await Promise.all([
    peopleMap(ctx, rows.map((n) => n.author_id as string)),
    projectMap(ctx, rows.map((n) => n.project_id as string | null)),
  ]);
  return rows.map((n) => {
    const body = String(n.body ?? "");
    return {
      id: n.id,
      title: body.trim().split("\n")[0].slice(0, 120),
      ...(opts.full ? { text: body.slice(0, 4000) } : {}),
      author: people.get(n.author_id as string) ?? "Okänd",
      project: n.project_id ? (projects.get(n.project_id as string)?.name ?? null) : null,
      shared: Boolean(n.shared),
      updated: n.updated_at,
    };
  });
}

async function projectArg(ctx: McpContext, v: unknown): Promise<Resolved<{ id: string; name: string; code: string | null }>> {
  const input = str(v);
  if (!input) return { error: fail("Ange vilken kund.") };
  return resolveProject(ctx, input);
}

async function taskArg(ctx: McpContext, v: unknown): Promise<Resolved<TaskRow>> {
  const input = str(v);
  if (!input) return { error: fail("Ange vilket ärende.") };
  return resolveTask(ctx, input);
}

/** Hittar en person (namn eller e-post). Standard: aktiva anställda. */
async function resolvePerson(
  ctx: McpContext,
  input: string,
  opts: { includeCustomers?: boolean; includeInactive?: boolean } = {},
): Promise<Resolved<{ id: string; name: string; email: string | null }>> {
  if (!input) return { error: fail("Ange vem.") };
  const lower = input.toLowerCase();
  if (["jag", "mig", "me"].includes(lower)) {
    const { data } = await ctx.db.from("profiles").select("full_name, email").eq("id", ctx.userId).maybeSingle();
    return { found: { id: ctx.userId, name: data?.full_name || data?.email || "Du", email: data?.email ?? null } };
  }
  const { data } = await ctx.db.from("profiles").select("id, full_name, email, active, user_type");
  // Kunder får bara träff på personer i sina egna projekt (som i appen) – annars läcker namn och e-post
  let visible: Set<string> | null = null;
  if (ctx.isCustomer) {
    const { data: members } = ctx.memberProjectIds.length
      ? await ctx.db.from("project_members").select("user_id").in("project_id", ctx.memberProjectIds)
      : { data: [] };
    visible = new Set((members ?? []).map((m) => m.user_id as string));
  }
  const people = (data ?? []).filter(
    (p) => (opts.includeInactive || p.active !== false) && (opts.includeCustomers || p.user_type !== "kund") && (!visible || visible.has(p.id)),
  );
  const exact = people.filter((p) => p.email?.toLowerCase() === lower || p.full_name?.toLowerCase() === lower);
  const hits = exact.length ? exact : people.filter((p) => `${p.full_name ?? ""} ${p.email ?? ""}`.toLowerCase().includes(lower));
  if (!hits.length) return { error: fail(`Hittar ingen som heter ”${input}”.`) };
  if (hits.length > 1) return { error: fail(`Flera matchar ”${input}”. Fråga vem som avses.`, hits.map((p) => p.full_name ?? p.email)) };
  return { found: { id: hits[0].id, name: hits[0].full_name || hits[0].email || "Okänd", email: hits[0].email } };
}

function isValidDate(s: string) {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function addDaysISO(s: string, days: number) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Måndagen i veckan för ett datum. */
function mondayOf(s: string) {
  const d = new Date(`${s}T00:00:00Z`);
  return addDaysISO(s, -((d.getUTCDay() + 6) % 7));
}

/** Escapar % och _ så att användarens text matchas bokstavligt i ilike. */
function likeText(s: string) {
  return `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function parseHours(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", ".").replace(/\s*h$/i, ""));
  return Number.isFinite(n) ? n : null;
}

async function projectMap(ctx: McpContext, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const map = new Map<string, { name: string; code: string | null }>();
  if (!unique.length) return map;
  const { data } = await ctx.db.from("projects").select("id, name, code").in("id", unique);
  for (const p of data ?? []) map.set(p.id, { name: p.name, code: p.code });
  return map;
}

async function peopleMap(ctx: McpContext, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const { data } = await ctx.db.from("profiles").select("id, full_name, email").in("id", unique);
  for (const p of data ?? []) map.set(p.id, p.full_name || p.email || "Okänd");
  return map;
}

function taskKey(t: TaskRow, projects: Map<string, { name: string; code: string | null }>) {
  const code = t.project_id ? projects.get(t.project_id)?.code : null;
  return code && t.number ? `${code}-${t.number}` : t.id;
}

async function describe(ctx: McpContext, rows: TaskRow[]) {
  const [projects, people] = await Promise.all([
    projectMap(ctx, rows.map((t) => t.project_id)),
    peopleMap(ctx, rows.map((t) => t.assignee_id)),
  ]);
  return rows.map((t) => ({
    key: taskKey(t, projects),
    title: t.title,
    status: STATUS_LABEL[t.status] ?? t.status,
    assignee: t.assignee_id ? (people.get(t.assignee_id) ?? "Okänd") : null,
    estimate_hours: t.estimate_hours === null ? null : Number(t.estimate_hours),
    priority: t.priority,
    due_date: t.due_date,
    project: t.project_id ? (projects.get(t.project_id)?.name ?? null) : null,
  }));
}

type Resolved<T> = { found: T } | { error: ToolResult };

/**
 * Hittar ett ärende från nyckel (HIL-12), id eller del av titeln.
 * `anyProject`: hoppar över medlemskontrollen (canSeeTask) – används av report_time,
 * där man precis som i appen får rapportera egen tid på vilket projekt som helst.
 */
async function resolveTask(ctx: McpContext, input: string, opts: { anyProject?: boolean } = {}): Promise<Resolved<TaskRow>> {
  const allowed = (t: TaskRow) => opts.anyProject || canSeeTask(ctx, t);

  if (UUID.test(input)) {
    const { data } = await ctx.db.from("tasks").select(TASK_COLUMNS).eq("id", input).maybeSingle();
    const t = data as TaskRow | null;
    if (t && allowed(t)) return { found: t };
    return { error: fail(`Hittar inget ärende med id ${input}.`) };
  }

  const key = KEY.exec(input);
  if (key) {
    const { data: project } = await ctx.db
      .from("projects")
      .select("id")
      .eq("code", key[1].toUpperCase())
      .maybeSingle();
    if (project) {
      const { data } = await ctx.db
        .from("tasks")
        .select(TASK_COLUMNS)
        .eq("project_id", project.id)
        .eq("number", Number(key[2]))
        .maybeSingle();
      const t = data as TaskRow | null;
      if (t && allowed(t)) return { found: t };
    }
    return {
      error: fail(
        opts.anyProject
          ? `Hittar inget ärende med nyckeln ${input.toUpperCase()}.`
          : `Hittar inget ärende med nyckeln ${input.toUpperCase()} som du har tillgång till.`,
      ),
    };
  }

  // Sökning på titel bara bland ärenden du får se – annars läcker andra projekts ärenden i felmeddelandet
  const { data } = await visibleTasks(ctx)
    .ilike("title", likeText(input))
    .order("updated_at", { ascending: false })
    .limit(10);
  const rows = (data ?? []) as TaskRow[];
  if (rows.length === 0) return { error: fail(`Hittar inget ärende som matchar ”${input}”. Prova search_tasks.`) };

  const exact = rows.filter((t) => t.title.toLowerCase() === input.toLowerCase());
  if (exact.length === 1) return { found: exact[0] };
  if (rows.length === 1) return { found: rows[0] };

  // Föredra öppna ärenden om bara ett av dem är öppet
  const open = rows.filter((t) => t.status !== "done");
  if (open.length === 1) return { found: open[0] };

  return {
    error: fail(
      `Flera ärenden matchar ”${input}”. Fråga användaren vilket som avses och anropa igen med nyckeln.`,
      await describe(ctx, rows),
    ),
  };
}

/** Hittar ett projekt användaren får se, från id, nyckel (HIL) eller namn. */
async function resolveProject(
  ctx: McpContext,
  input: string,
  opts: { anyProject?: boolean } = {},
): Promise<Resolved<{ id: string; name: string; code: string | null }>> {
  let q = ctx.db.from("projects").select("id, name, code");
  // Tid får rapporteras på vilket projekt som helst (som i appen), annat bara på dina projekt
  // Kunder ser aldrig andra projekt än sina egna, oavsett verktyg
  if (!ctx.isAdmin && (!opts.anyProject || ctx.isCustomer)) {
    if (!ctx.memberProjectIds.length) return { error: fail("Du är inte medlem i något projekt.") };
    q = q.in("id", ctx.memberProjectIds);
  }
  const { data } = await q;
  const projects = (data ?? []) as { id: string; name: string; code: string | null }[];
  const lower = input.toLowerCase();

  const direct =
    projects.find((p) => p.id === input) ??
    projects.find((p) => p.code?.toLowerCase() === lower) ??
    projects.find((p) => p.name.toLowerCase() === lower);
  if (direct) return { found: direct };

  const partial = projects.filter((p) => p.name.toLowerCase().includes(lower));
  if (partial.length === 1) return { found: partial[0] };
  if (partial.length > 1) {
    return {
      error: fail(
        `Flera projekt matchar ”${input}”. Fråga vilket som avses.`,
        partial.map((p) => ({ id: p.id, name: p.name, code: p.code })),
      ),
    };
  }
  return {
    error: fail(
      opts.anyProject
        ? `Hittar inget projekt ”${input}”. Använd list_projects med all: true för att se alla projekt.`
        : `Hittar inget projekt ”${input}” som du är medlem i. Använd list_projects för att se dina projekt.`,
    ),
  };
}

type Column = { id: string; name: string; position: number; task_status: string | null };

/** Projektets kolumner i brädets ordning (första brädet först). */
async function projectColumns(ctx: McpContext, projectId: string): Promise<Column[]> {
  const { data: boards } = await ctx.db
    .from("boards")
    .select("id")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  const boardIds = (boards ?? []).map((b) => b.id as string);
  if (!boardIds.length) return [];
  const { data: cols } = await ctx.db
    .from("board_columns")
    .select("id, name, position, task_status, board_id")
    .in("board_id", boardIds);
  return ((cols ?? []) as (Column & { board_id: string })[]).sort(
    (a, b) => boardIds.indexOf(a.board_id) - boardIds.indexOf(b.board_id) || a.position - b.position,
  );
}

async function nextSortOrder(ctx: McpContext, columnId: string) {
  const { data } = await ctx.db
    .from("tasks")
    .select("sort_order")
    .eq("board_column_id", columnId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  return ((data?.sort_order as number | undefined) ?? -1) + 1;
}

// ---------------------------------------------------------------------------
// Verktygen
// ---------------------------------------------------------------------------

export const TOOLS: Tool[] = [
  {
    name: "list_projects",
    description:
      "Listar projekten (kunderna) i Hilltop: id, namn och nyckel (t.ex. HIL). Standard: projekt du är medlem i. all: true listar alla aktiva projekt, som tid också kan rapporteras på.",
    inputSchema: {
      type: "object",
      properties: { all: { type: "boolean", description: "Alla aktiva projekt, inte bara mina (för tidrapportering)" } },
      additionalProperties: false,
    },
    async run(ctx, args) {
      let q = ctx.db.from("projects").select("id, name, code, status").neq("status", "pausat").order("name");
      const all = args.all === true && !ctx.isCustomer;
      if (!ctx.isAdmin && !all) {
        if (!ctx.memberProjectIds.length) return ok("Du är inte medlem i något projekt än.");
        q = q.in("id", ctx.memberProjectIds);
      }
      const { data, error } = await q;
      if (error) return fail("Projekten kunde inte hämtas.");
      return ok(`${data.length} projekt.`, data);
    },
  },

  {
    name: "search_tasks",
    description:
      "Söker bland ärenden användaren får se. Matchar nyckel (t.ex. HIL-12) eller del av titeln. Returnerar nyckel, titel, status, ansvarig, estimat och projekt.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Nyckel (HIL-12) eller del av titeln" },
        project: { type: "string", description: "Begränsa till ett projekt (namn, nyckel eller id)" },
        mine: { type: "boolean", description: "Bara ärenden som är tilldelade mig" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      const query = str(args.query);
      const projectInput = str(args.project);

      if (query && (KEY.test(query) || UUID.test(query))) {
        const res = await resolveTask(ctx, query);
        if ("error" in res) return res.error;
        return ok("1 ärende.", await describe(ctx, [res.found]));
      }

      let q = visibleTasks(ctx);
      if (projectInput) {
        const p = await resolveProject(ctx, projectInput);
        if ("error" in p) return p.error;
        q = q.eq("project_id", p.found.id);
      }
      if (args.mine === true) q = q.eq("assignee_id", ctx.userId);
      if (query) q = q.ilike("title", likeText(query));

      const { data, error } = await q.order("updated_at", { ascending: false }).limit(25);
      if (error) return fail("Ärendena kunde inte hämtas.");
      const rows = (data ?? []) as TaskRow[];
      if (!rows.length) return ok("Inga ärenden matchade.");
      return ok(`${rows.length} ärenden${rows.length === 25 ? " (visar de 25 senast ändrade)" : ""}.`, await describe(ctx, rows));
    },
  },

  {
    name: "report_time",
    description:
      "Rapporterar tid för den inloggade användaren – på ett ärende ELLER direkt på ett projekt med en kommentar (precis som i appen: ärende eller kommentar räcker, ett ärende behövs inte). " +
      "Anropa direkt utan att söka först: ärendet anges med nyckel (HIL-12), id eller del av titeln, projektet med namn, nyckel eller id. Matchar flera får du alternativen tillbaka. " +
      "Tid i timmar, i kvartar (t.ex. 1.5). Datum YYYY-MM-DD, standard idag.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Ärende: nyckel (HIL-12), id eller del av titeln. Valfritt om project och note anges." },
        project: { type: "string", description: "Projekt/kund: namn, nyckel (HMH) eller id. Behövs när inget ärende anges." },
        note: { type: "string", description: "Kommentar: vad som gjordes. Krävs om inget ärende anges." },
        hours: { type: "number", description: "Antal timmar, i kvartar (0.25–24)" },
        date: { type: "string", description: "Datum YYYY-MM-DD (standard: idag)" },
        subproject: { type: "string", description: "Delprojekt (namn), om projektet har flera" },
        work_type: { type: "string", description: "Typ av arbete, t.ex. Design, Frontend, Kundmöte (valfritt)" },
      },
      required: ["hours"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail("Kunder kan inte rapportera tid.");
      const taskInput = str(args.task);
      const projectInput = str(args.project);
      const note = str(args.note)?.slice(0, 2000) ?? null;
      if (!taskInput && !projectInput) return fail("Ange ett ärende, eller ett projekt med en kommentar.");
      if (!taskInput && !note) return fail("Utan ärende behövs en kommentar om vad som gjordes (note).");
      const hours = parseHours(args.hours);
      if (hours === null || hours <= 0 || hours > 24) return fail("Ange tiden som ett antal timmar mellan 0,25 och 24.");
      if (Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-9) return fail("Tid rapporteras i kvartar, t.ex. 0.25, 0.5, 1.75.");
      const date = str(args.date) ?? todayFor(ctx);
      if (!isValidDate(date)) return fail("Datumet ska vara på formen YYYY-MM-DD.");

      // Ärende och projekt slås upp samtidigt
      const [taskRes, projectRes] = await Promise.all([
        taskInput ? resolveTask(ctx, taskInput, { anyProject: true }) : null,
        projectInput ? resolveProject(ctx, projectInput, { anyProject: true }) : null,
      ]);
      if (taskRes && "error" in taskRes) return taskRes.error;
      if (projectRes && "error" in projectRes) return projectRes.error;
      const task = taskRes?.found ?? null;
      const projectId = task?.project_id ?? projectRes?.found.id ?? null;
      if (!projectId) return fail("Ärendet saknar projekt. Ange vilket projekt tiden gäller (project).");
      if (task && projectRes && task.project_id && task.project_id !== projectRes.found.id) {
        return fail(`Ärendet hör inte till projektet ${projectRes.found.name}.`);
      }

      const subInput = str(args.subproject)?.toLowerCase();
      const typeInput = str(args.work_type)?.toLowerCase();
      // Som i appen: delprojekt (ett väljs automatiskt, flera = väntar på ditt val) och debiterbart från projektet
      const [{ data: subs }, { data: project }, { data: types }] = await Promise.all([
        ctx.db.from("subprojects").select("id, name").eq("project_id", projectId).eq("active", true),
        ctx.db.from("projects").select("name, code, billable").eq("id", projectId).maybeSingle(),
        typeInput ? ctx.db.from("work_types").select("id, key, name") : Promise.resolve({ data: [] as { id: string; key: string; name: string }[] }),
      ]);
      const subList = (subs ?? []) as { id: string; name: string }[];
      let subId: string | null = subList.length === 1 ? subList[0].id : null;
      if (subList.length > 1 && subInput) {
        const match = subList.filter((sp) => sp.name.toLowerCase() === subInput || sp.name.toLowerCase().includes(subInput));
        if (match.length !== 1) return fail(`Välj delprojekt: ${subList.map((sp) => sp.name).join(", ")}.`);
        subId = match[0].id;
      }
      const needsSub = subList.length > 1 && !subId;
      let workTypeId: string | null = null;
      if (typeInput) {
        const list = (types ?? []) as { id: string; key: string; name: string }[];
        const match = list.filter((w) => w.key === typeInput || w.name.toLowerCase() === typeInput || w.name.toLowerCase().includes(typeInput));
        if (match.length !== 1) return fail(`Hittar ingen arbetstyp ”${args.work_type}”. Finns: ${list.map((w) => w.name).join(", ")}.`);
        workTypeId = match[0].id;
      }

      const p = project as { name: string; code: string | null; billable?: boolean } | null;
      const { error } = await ctx.db.from("time_entries").insert({
        user_id: ctx.userId,
        task_id: task?.id ?? null,
        project_id: projectId,
        subproject_id: subId,
        work_type_id: workTypeId,
        billable: p?.billable !== false,
        date,
        hours,
        description: note,
        status: needsSub ? "pending" : "approved",
      });
      if (error) return fail("Tiden kunde inte sparas.");

      const [info, { data: day }] = await Promise.all([
        task ? describe(ctx, [task]).then((d) => d[0]) : null,
        ctx.db.from("time_entries").select("hours").eq("user_id", ctx.userId).eq("date", date).eq("status", "approved"),
      ]);
      const dayTotal = (day ?? []).reduce((sum, e) => sum + Number(e.hours), 0);
      // Titeln visas bara om du får se ärendet – tid får rapporteras på vilket projekt som helst, men det ska inte avslöja andras ärenden
      const label = task && info ? (canSeeTask(ctx, task) ? `${info.key} ”${task.title}”` : info.key) : `${p?.name ?? "projektet"}${note ? ` (”${note}”)` : ""}`;
      if (needsSub) {
        return ok(`Sparade ${hours} h på ${label} den ${date}. Projektet har flera delprojekt (${subList.map((sp) => sp.name).join(", ")}) – välj vilket i Tidrapportering, eller rapportera igen med subproject, så godkänns tiden.`);
      }
      return ok(`Rapporterade ${hours} h på ${label} den ${date}. Totalt den dagen: ${dayTotal} h.`);
    },
  },

  {
    name: "create_task",
    description:
      "Skapar ett nytt ärende. Med projekt hamnar det i första kolumnen på projektets bräde; utan projekt blir det ett eget ärende (Att göra). Ansvarig är som standard användaren själv. Tid kräver inget ärende – använd report_time direkt för det.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Ärendets titel" },
        project: { type: "string", description: "Projekt: namn, nyckel (t.ex. HIL) eller id. Utelämna för ett eget ärende utan projekt." },
        due_date: { type: "string", description: "Deadline YYYY-MM-DD (valfritt)" },
        description: { type: "string", description: "Beskrivning (valfri)" },
        assignee: { type: "string", description: "Ansvarig: namn eller e-post. Standard: jag." },
        estimate_hours: { type: "number", description: "Estimat i timmar (valfritt)" },
        priority: { type: "string", enum: ["low", "medium", "high"], description: "Prioritet (standard: medium)" },
      },
      required: ["title"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const title = str(args.title)?.slice(0, 300);
      if (!title) return fail("Ärendet behöver en titel.");
      const projectInput = str(args.project);
      const due = str(args.due_date) ?? null;
      if (due && !isValidDate(due)) return fail("Deadline ska vara på formen YYYY-MM-DD.");
      if (ctx.isCustomer && !projectInput) return fail("Ange vilket projekt ärendet hör till.");

      const priority = str(args.priority) ?? "medium";
      if (!["low", "medium", "high"].includes(priority)) return fail("Prioritet ska vara low, medium eller high.");

      let estimate: number | null = null;
      if (args.estimate_hours !== undefined && args.estimate_hours !== null) {
        estimate = parseHours(args.estimate_hours);
        if (estimate === null || estimate < 0 || estimate > 9999) return fail("Estimatet ska vara ett antal timmar.");
      }

      if (!projectInput) {
        // Eget ärende utan projekt – som när man lägger in något i veckoplanen
        if (str(args.assignee) && !["jag", "mig", "me"].includes(str(args.assignee)!.toLowerCase())) {
          return fail("Ärenden utan projekt kan bara vara dina egna. Ange ett projekt för att tilldela någon annan.");
        }
        const { data, error } = await asUser(ctx, async () => (await createUserClient())
          .from("tasks")
          .insert({
            title,
            description: str(args.description)?.slice(0, 10000) ?? null,
            project_id: null,
            status: "todo",
            assignee_id: ctx.userId,
            created_by: ctx.userId,
            assigned_by: ctx.userId,
            estimate_hours: estimate,
            priority,
            due_date: due,
            source: "claude",
            ai_generated: true,
          })
          .select(TASK_COLUMNS)
          .single());
        if (error || !data) return fail("Ärendet kunde inte skapas.");
        return ok(`Skapade ditt ärende ”${title}” (utan projekt).`, (await describe(ctx, [data as TaskRow]))[0]);
      }

      const p = await resolveProject(ctx, projectInput);
      if ("error" in p) return p.error;
      const project = p.found;
      if (!canSeeProject(ctx, project.id)) return fail("Du har inte tillgång till projektet.");

      // Ansvarig: bland projektets medlemmar
      let assigneeId = ctx.userId;
      const assigneeInput = str(args.assignee);
      if (assigneeInput && !["jag", "mig", "me"].includes(assigneeInput.toLowerCase())) {
        const { data: members } = await ctx.db.from("project_members").select("user_id").eq("project_id", project.id);
        const ids = (members ?? []).map((m) => m.user_id as string);
        const { data: people } = ids.length
          ? await ctx.db.from("profiles").select("id, full_name, email, active").in("id", ids)
          : { data: [] };
        const lower = assigneeInput.toLowerCase();
        const active = (people ?? []).filter((x) => x.active !== false);
        const exact = active.filter(
          (x) => x.email?.toLowerCase() === lower || x.full_name?.toLowerCase() === lower,
        );
        const fuzzy = exact.length
          ? exact
          : active.filter((x) => x.full_name?.toLowerCase().includes(lower) || x.email?.toLowerCase().includes(lower));
        if (fuzzy.length === 0) return fail(`Hittar ingen medlem i ${project.name} som heter ”${assigneeInput}”.`);
        if (fuzzy.length > 1) {
          return fail(
            `Flera i ${project.name} matchar ”${assigneeInput}”. Fråga vem som avses.`,
            fuzzy.map((x) => ({ name: x.full_name, email: x.email })),
          );
        }
        assigneeId = fuzzy[0].id;
      }
      if (!(await mayAssign(ctx, project.id, assigneeId))) return fail(CUSTOMER_ASSIGNEE);

      const columns = await projectColumns(ctx, project.id);
      const first = columns[0];

      // Skrivs som användaren (inte med service-nyckeln), så att historiken får rätt namn,
      // notiserna hoppar över den som gjorde ändringen och databasens egna regler gäller
      const { data, error } = await asUser(ctx, async () => (await createUserClient())
        .from("tasks")
        .insert({
          title,
          description: str(args.description)?.slice(0, 10000) ?? null,
          project_id: project.id,
          board_column_id: first?.id ?? null,
          sort_order: first ? await nextSortOrder(ctx, first.id) : 0,
          status: first?.task_status ?? "todo",
          assignee_id: assigneeId,
          created_by: ctx.userId,
          assigned_by: ctx.userId,
          estimate_hours: estimate,
          priority,
          due_date: due,
          source: "claude",
          ai_generated: true,
        })
        .select(TASK_COLUMNS)
        .single());
      if (error || !data) return fail("Ärendet kunde inte skapas.");

      const [info] = await describe(ctx, [data as TaskRow]);
      return ok(`Skapade ${info.key} ”${title}” i ${project.name}.`, info);
    },
  },

  {
    name: "update_task_status",
    description:
      "Ändrar status på ett ärende genom att flytta det till rätt kolumn på projektets bräde. Status: todo, in_progress, done – eller namnet på en kolumn (t.ex. ”Granskning”).",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Nyckel (HIL-12), id eller del av titeln" },
        status: { type: "string", description: "todo, in_progress, done eller ett kolumnnamn" },
      },
      required: ["task", "status"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const taskInput = str(args.task);
      const statusInput = str(args.status);
      if (!taskInput || !statusInput) return fail("Ange ärende och status.");

      const res = await resolveTask(ctx, taskInput);
      if ("error" in res) return res.error;
      const task = res.found;
      // Claude-kopplingen går förbi databasens kundspärr (service-nyckeln), så samma regel som i appen gäller här:
      // status på supportärenden sköter teamet.
      if (ctx.isCustomer && task.is_support) return fail("Status på supportärenden sköter teamet. Du kan följa och kommentera ärendet i Hilltop.");

      const lower = statusInput.toLowerCase();
      const alias = STATUS_ALIASES[lower];
      const columns = task.project_id ? await projectColumns(ctx, task.project_id) : [];

      let column: Column | undefined = columns.find((c) => c.name.toLowerCase() === lower);
      if (!column && alias) column = columns.find((c) => c.task_status === alias);

      let status: string | null;
      if (column) {
        status = column.task_status;
      } else if (alias && !columns.length) {
        status = alias; // ärende utan bräde: byt bara status
      } else {
        return fail(
          `Hittar ingen kolumn ”${statusInput}”.`,
          columns.length ? { kolumner: columns.map((c) => c.name) } : undefined,
        );
      }

      const patch: Record<string, unknown> = {};
      if (column) {
        patch.board_column_id = column.id;
        if (column.id !== task.board_column_id) patch.sort_order = await nextSortOrder(ctx, column.id);
      }
      if (status) {
        patch.status = status;
        patch.completed_at = status === "done" ? new Date().toISOString() : null;
      }

      const { data: moved, error } = await asUser(ctx, async () => (await createUserClient()).from("tasks").update(patch).eq("id", task.id).select("id"));
      if (error || !moved?.length) return fail("Statusen kunde inte ändras.");

      const [info] = await describe(ctx, [task]);
      const label = column?.name ?? STATUS_LABEL[status ?? ""] ?? statusInput;
      return ok(`${info.key} ”${task.title}” är nu i ${label}.`);
    },
  },

  {
    name: "my_tasks",
    description:
      "Visar mina öppna ärenden (tilldelade mig och inte klara) och mina öppna snabbuppgifter (privat att göra-lista i Mitt arbete, utan projekt).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(ctx) {
      const [{ data, error }, quick] = await Promise.all([
        ctx.db
          .from("tasks")
          .select(TASK_COLUMNS)
          .eq("assignee_id", ctx.userId)
          .eq("is_event", false)
          .neq("status", "done")
          .order("due_date", { ascending: true, nullsFirst: false })
          .order("updated_at", { ascending: false })
          .limit(50),
        quickTasks(ctx).catch(() => [] as QuickTask[]),
      ]);
      if (error) return fail("Ärendena kunde inte hämtas.");
      const rows = (data ?? []) as TaskRow[];
      const openQuick = quick.filter((t) => !t.done);
      if (!rows.length && !openQuick.length) return ok("Du har inga öppna ärenden och inga snabbuppgifter.");
      return ok(`Du har ${rows.length} öppna ärenden och ${openQuick.length} öppna snabbuppgifter.`, {
        tasks: rows.length ? await describe(ctx, rows) : [],
        quick_tasks: openQuick.map(quickTaskOut),
      });
    },
  },

  {
    name: "quick_tasks",
    description:
      "Visar mina snabbuppgifter: den privata att göra-listan överst i Mitt arbete (saker utan projekt). Öppna och de som bockats av i dag.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(ctx) {
      let list: QuickTask[];
      try {
        list = await quickTasks(ctx);
      } catch {
        return fail("Snabbuppgifterna kunde inte hämtas.");
      }
      if (!list.length) return ok("Du har inga snabbuppgifter.");
      const open = list.filter((t) => !t.done);
      return ok(`Du har ${open.length} öppna snabbuppgifter${list.length > open.length ? ` och ${list.length - open.length} som är klara i dag` : ""}.`, list.map(quickTaskOut));
    },
  },

  {
    name: "add_quick_task",
    description:
      "Lägger till en snabbuppgift i min privata att göra-lista i Mitt arbete (utan projekt). Använd när användaren ber om en snabbuppgift eller en påminnelse till sig själv, inte för ärenden i ett projekt.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Vad som ska göras" },
        description: { type: "string", description: "Mer detaljer (valfritt)" },
        estimate_hours: { type: "number", description: "Estimat i timmar (valfritt)" },
      },
      required: ["title"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const title = str(args.title)?.slice(0, 300);
      if (!title) return fail("Skriv vad som ska göras.");
      const estimate = typeof args.estimate_hours === "number" && args.estimate_hours >= 0 && args.estimate_hours <= 1000 ? args.estimate_hours : null;
      const { data, error } = await ctx.db
        .from("inbox_todos")
        .insert({ user_id: ctx.userId, title, description: str(args.description)?.slice(0, 10000) ?? null, estimate_hours: estimate })
        .select("id, title, done, description, estimate_hours")
        .single();
      if (error || !data) return fail("Snabbuppgiften kunde inte sparas.");
      return ok(`Snabbuppgiften ”${title}” är tillagd i Mitt arbete.`, quickTaskOut(data as QuickTask));
    },
  },

  {
    name: "complete_quick_task",
    description:
      "Bockar av (eller återställer) en av mina snabbuppgifter. En avbockad snabbuppgift blir ett tidsförslag i tidrapporten som väntar på godkännande, precis som i appen.",
    inputSchema: {
      type: "object",
      properties: {
        quick_task: { type: "string", description: "Snabbuppgiftens id eller del av titeln" },
        done: { type: "boolean", description: "true = klar (standard), false = inte klar" },
      },
      required: ["quick_task"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const input = str(args.quick_task);
      if (!input) return fail("Ange vilken snabbuppgift.");
      const done = args.done !== false;
      let list: QuickTask[];
      try {
        list = await quickTasks(ctx);
      } catch {
        return fail("Snabbuppgifterna kunde inte hämtas.");
      }
      const needle = input.toLowerCase();
      const exact = list.filter((t) => t.id === input || t.title.toLowerCase() === needle);
      const hits = exact.length ? exact : list.filter((t) => t.title.toLowerCase().includes(needle));
      if (!hits.length) return fail(`Hittade ingen snabbuppgift som matchar ”${input}”.`, list.filter((t) => !t.done).map(quickTaskOut));
      if (hits.length > 1) return fail(`Flera snabbuppgifter matchar ”${input}” – vilken menar du?`, hits.map(quickTaskOut));
      const todo = hits[0];
      if (todo.done === done) return ok(`”${todo.title}” är redan ${done ? "klar" : "inte klar"}.`);

      const { error } = await ctx.db
        .from("inbox_todos")
        .update({ done, done_at: done ? new Date().toISOString() : null })
        .eq("id", todo.id)
        .eq("user_id", ctx.userId);
      if (error) return fail("Snabbuppgiften kunde inte sparas.");

      // Samma regel som i appen: klar = tidsförslag (projekt väljs vid godkännande), tillbaka = förslaget tas bort
      const sourceKey = `todo:${todo.id}`;
      if (done) {
        const est = Number(todo.estimate_hours);
        await ctx.db.from("time_entries").upsert(
          {
            user_id: ctx.userId,
            source_key: sourceKey,
            date: todayFor(ctx),
            hours: est > 0 ? Math.min(24, Math.max(0.25, Math.round(est * 4) / 4)) : 0.5,
            description: todo.title.slice(0, 500),
            task_id: null,
            project_id: null,
            status: "pending",
          },
          { onConflict: "user_id,source_key", ignoreDuplicates: true },
        );
      } else {
        await ctx.db.from("time_entries").delete().eq("user_id", ctx.userId).eq("source_key", sourceKey).eq("status", "pending").eq("locked", false);
      }
      return ok(done ? `”${todo.title}” är bockad som klar och ligger som tidsförslag i tidrapporten.` : `”${todo.title}” är inte längre klar.`);
    },
  },

  {
    name: "my_time",
    description:
      "Sammanfattar min rapporterade tid för en period (standard: denna vecka, måndag–söndag). Datum som YYYY-MM-DD.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Från och med, YYYY-MM-DD" },
        to: { type: "string", description: "Till och med, YYYY-MM-DD" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      const today = todayFor(ctx);
      const from = str(args.from) ?? mondayOf(today);
      const to = str(args.to) ?? addDaysISO(mondayOf(today), 6);
      if (!isValidDate(from) || !isValidDate(to)) return fail("Datum ska vara på formen YYYY-MM-DD.");
      if (from > to) return fail("Från-datumet ligger efter till-datumet.");

      const { data, error } = await ctx.db
        .from("time_entries")
        .select("id, date, hours, description, status, task_id, project_id")
        .eq("user_id", ctx.userId)
        .neq("status", "dismissed")
        .gte("date", from)
        .lte("date", to)
        .order("date")
        .limit(1000);
      if (error) return fail("Tiden kunde inte hämtas.");
      const entries = data ?? [];

      const taskIds = [...new Set(entries.map((e) => e.task_id as string | null).filter((x): x is string => Boolean(x)))];
      const { data: taskRows } = taskIds.length
        ? await ctx.db.from("tasks").select(TASK_COLUMNS).in("id", taskIds)
        : { data: [] };
      const tasks = (taskRows ?? []) as TaskRow[];
      const projects = await projectMap(ctx, [...entries.map((e) => e.project_id as string | null), ...tasks.map((t) => t.project_id)]);
      const taskById = new Map(tasks.map((t) => [t.id, t]));

      const sum = (list: typeof entries) => list.reduce((s, e) => s + Number(e.hours), 0);
      const perDay: Record<string, number> = {};
      const perProject: Record<string, number> = {};
      for (const e of entries) {
        perDay[e.date] = (perDay[e.date] ?? 0) + Number(e.hours);
        const name = e.project_id ? (projects.get(e.project_id)?.name ?? "Okänt projekt") : "Utan projekt";
        perProject[name] = (perProject[name] ?? 0) + Number(e.hours);
      }
      const pending = entries.filter((e) => e.status === "pending");

      return ok(`Du har rapporterat ${sum(entries)} h mellan ${from} och ${to}.`, {
        total_hours: sum(entries),
        pending_approval: pending.length,
        per_day: perDay,
        per_project: perProject,
        entries: entries.slice(0, 200).map((e) => {
          const t = e.task_id ? taskById.get(e.task_id) : undefined;
          return {
            id: e.id,
            date: e.date,
            hours: Number(e.hours),
            task: t ? `${taskKey(t, projects)} ${t.title}` : null,
            note: e.description,
            status: e.status === "pending" ? "att godkänna" : "godkänd",
          };
        }),
      });
    },
  },

  // -------------------------------------------------------------------------
  // Ärenden: detaljer, ändringar och kommentarer
  // -------------------------------------------------------------------------

  {
    name: "get_task",
    description:
      "Visar allt om ett ärende: beskrivning, status, projekt, epic, sprint, ansvarig, estimat, rapporterad tid, checklista, deluppgifter och de senaste kommentarerna.",
    inputSchema: {
      type: "object",
      properties: { task: { type: "string", description: "Nyckel (HIL-12), id eller del av titeln" } },
      required: ["task"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const input = str(args.task);
      if (!input) return fail("Ange vilket ärende.");
      const res = await resolveTask(ctx, input);
      if ("error" in res) return res.error;
      const t = res.found;
      const [{ data: full }, { data: comments }, { data: checklist }, { data: subs }, { data: time }, { data: git }] = await Promise.all([
        ctx.db
          .from("tasks")
          .select("description, created_at, updated_at, completed_at, scheduled_date, start_at, end_at, epics(name), sprints!tasks_sprint_id_fkey(name, status), releases(name), support_type, sla_due_at, in_backlog, figma_url, created_by")
          .eq("id", t.id)
          .maybeSingle(),
        ctx.db.from("task_comments").select("body, created_at, author_id").eq("task_id", t.id).order("created_at", { ascending: false }).limit(20),
        ctx.db.from("task_checklist_items").select("text, done").eq("task_id", t.id).order("position"),
        ctx.db.from("tasks").select(TASK_COLUMNS).eq("parent_id", t.id).order("sort_order"),
        ctx.db.from("time_entries").select("hours").eq("task_id", t.id).eq("status", "approved"),
        // Kod, grenar och PR:er visas inte för kunder (som i appen)
        ctx.isCustomer
          ? Promise.resolve({ data: [] })
          : ctx.db.from("task_git_links").select("repo, kind, ref, title, url, state, environment").eq("task_id", t.id).order("updated_at", { ascending: false }).limit(20),
      ]);
      const f = (full ?? {}) as Record<string, unknown> & {
        epics?: { name: string } | null;
        sprints?: { name: string; status: string } | null;
        releases?: { name: string } | null;
      };
      const people = await peopleMap(ctx, [...(comments ?? []).map((c) => c.author_id as string), f.created_by as string | null]);
      const [info] = await describe(ctx, [t]);
      return ok(`${info.key} ”${t.title}”`, {
        ...info,
        description: f.description ?? null,
        epic: f.epics?.name ?? null,
        sprint: f.sprints ? `${f.sprints.name} (${f.sprints.status === "active" ? "pågår" : f.sprints.status === "closed" ? "avslutad" : "planerad"})` : null,
        release: f.releases?.name ?? null,
        code: git?.length
          ? {
              status: CODE_STATUS_LABEL[codeStatus(git as GitLink[]) ?? "dev"],
              links: git.map((g) => ({ kind: g.kind, repo: g.repo, ref: g.ref, title: g.title, url: g.url, state: g.state, environment: g.environment })),
            }
          : undefined,
        in_backlog: f.in_backlog ?? false,
        planned_date: f.scheduled_date ?? null,
        support: t.is_support ? { type: f.support_type ?? null, sla_due_at: f.sla_due_at ?? null } : undefined,
        figma: f.figma_url ?? undefined,
        created_by: f.created_by ? (people.get(f.created_by as string) ?? null) : null,
        created_at: f.created_at,
        completed_at: f.completed_at ?? null,
        reported_hours: Math.round((time ?? []).reduce((s, r) => s + Number(r.hours), 0) * 100) / 100,
        checklist: (checklist ?? []).map((c) => `${c.done ? "[x]" : "[ ]"} ${c.text}`),
        subtasks: subs?.length ? await describe(ctx, subs as TaskRow[]) : [],
        latest_comments: (comments ?? []).reverse().map((c) => ({
          author: people.get(c.author_id as string) ?? "Okänd",
          at: c.created_at,
          text: c.body,
        })),
      });
    },
  },

  {
    name: "update_task",
    description:
      "Ändrar ett ärende: titel, beskrivning, ansvarig, estimat, deadline, prioritet, epic eller planerad dag. Ange bara det som ska ändras. Status ändras med update_task_status.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Nyckel (HIL-12), id eller del av titeln" },
        title: { type: "string" },
        description: { type: "string", description: "Ny beskrivning (ersätter den gamla)" },
        assignee: { type: "string", description: "Namn eller e-post, ”jag”, eller ”ingen” för att ta bort" },
        estimate_hours: { type: "number", description: "Estimat i timmar (0 = ta bort)" },
        due_date: { type: "string", description: "Deadline YYYY-MM-DD, eller ”ingen”" },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        epic: { type: "string", description: "Epicens namn i projektet, eller ”ingen”" },
        planned_date: { type: "string", description: "Dag i veckoplanen YYYY-MM-DD, eller ”ingen”" },
      },
      required: ["task"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const input = str(args.task);
      if (!input) return fail("Ange vilket ärende.");
      const res = await resolveTask(ctx, input);
      if ("error" in res) return res.error;
      const t = res.found;
      // Supportärenden: kunden får ändra rubrik och beskrivning, resten (prioritet, ansvarig, deadline …) sköter teamet
      if (ctx.isCustomer && t.is_support && Object.keys(args).some((k) => !["task", "title", "description"].includes(k) && args[k] !== undefined)) {
        return fail("På supportärenden kan du ändra rubrik och beskrivning. Resten sköter teamet – skriv en kommentar om något behöver ändras.");
      }
      const none = (v: string | undefined) => v !== undefined && ["ingen", "inget", "none", "-"].includes(v.toLowerCase());
      const patch: Record<string, unknown> = {};
      const changed: string[] = [];

      const title = str(args.title);
      if (title) {
        patch.title = title.slice(0, 500);
        changed.push("titel");
      }
      if (typeof args.description === "string") {
        patch.description = args.description.slice(0, 10000) || null;
        changed.push("beskrivning");
      }
      if (args.estimate_hours !== undefined) {
        const h = parseHours(args.estimate_hours);
        if (h === null || h < 0 || h > 9999) return fail("Estimatet ska vara ett antal timmar.");
        patch.estimate_hours = h === 0 ? null : h;
        patch.estimate_by_ai = false;
        changed.push("estimat");
      }
      const due = str(args.due_date);
      if (due) {
        if (!none(due) && !isValidDate(due)) return fail("Deadline ska vara på formen YYYY-MM-DD.");
        patch.due_date = none(due) ? null : due;
        changed.push("deadline");
      }
      const planned = str(args.planned_date);
      if (planned) {
        if (!none(planned) && !isValidDate(planned)) return fail("Planerad dag ska vara på formen YYYY-MM-DD.");
        patch.scheduled_date = none(planned) ? null : planned;
        if (none(planned)) {
          patch.start_at = null;
          patch.end_at = null;
        } else {
          // Har ärendet en tid följer den med till nya dagen: samma klockslag och längd
          const { data: slot, error: slotError } = await ctx.db.from("tasks").select("start_at, end_at").eq("id", t.id).maybeSingle();
          if (slotError) return fail("Ärendet kunde inte sparas.");
          if (slot?.start_at) {
            const start = zonedToUtc(planned, clockIn(slot.start_at as string, ctx.timeZone), ctx.timeZone);
            patch.start_at = start;
            patch.end_at = slot.end_at ? new Date(Date.parse(start) + Date.parse(slot.end_at as string) - Date.parse(slot.start_at as string)).toISOString() : null;
          }
        }
        changed.push("planerad dag");
      }
      const priority = str(args.priority);
      if (priority) {
        if (!["low", "medium", "high"].includes(priority)) return fail("Prioritet ska vara low, medium eller high.");
        patch.priority = priority;
        changed.push("prioritet");
      }
      const epic = str(args.epic);
      if (epic) {
        if (none(epic)) patch.epic_id = null;
        else {
          if (!t.project_id) return fail("Ärenden utan projekt har inga epics.");
          const { data: epics } = await ctx.db.from("epics").select("id, name").eq("project_id", t.project_id);
          const hit =
            (epics ?? []).find((e) => e.name.toLowerCase() === epic.toLowerCase()) ??
            (epics ?? []).filter((e) => e.name.toLowerCase().includes(epic.toLowerCase())).at(0);
          if (!hit) return fail(`Projektet har ingen epic ”${epic}”.`, (epics ?? []).map((e) => e.name));
          patch.epic_id = hit.id;
        }
        changed.push("epic");
      }
      const assignee = str(args.assignee);
      if (assignee) {
        if (none(assignee)) patch.assignee_id = null;
        else if (["jag", "mig", "me"].includes(assignee.toLowerCase())) patch.assignee_id = ctx.userId;
        else {
          if (!t.project_id) return fail("Ärenden utan projekt kan bara vara dina egna.");
          const { data: members } = await ctx.db.from("project_members").select("user_id").eq("project_id", t.project_id);
          const ids = (members ?? []).map((m) => m.user_id as string);
          const { data: people } = ids.length
            ? await ctx.db.from("profiles").select("id, full_name, email, active").in("id", ids)
            : { data: [] };
          const lower = assignee.toLowerCase();
          const active = (people ?? []).filter((p) => p.active !== false);
          const exact = active.filter((p) => p.email?.toLowerCase() === lower || p.full_name?.toLowerCase() === lower);
          const hits = exact.length ? exact : active.filter((p) => `${p.full_name ?? ""} ${p.email ?? ""}`.toLowerCase().includes(lower));
          if (!hits.length) return fail(`Hittar ingen i projektet som heter ”${assignee}”.`);
          if (hits.length > 1) return fail(`Flera matchar ”${assignee}”. Fråga vem som avses.`, hits.map((p) => p.full_name ?? p.email));
          patch.assignee_id = hits[0].id;
        }
        if (!(await mayAssign(ctx, t.project_id, patch.assignee_id as string | null))) return fail(CUSTOMER_ASSIGNEE);
        if (patch.assignee_id) {
          patch.assigned_by = ctx.userId;
          patch.assigned_at = new Date().toISOString();
        }
        changed.push("ansvarig");
      }
      if (!changed.length) return fail("Ange vad som ska ändras.");
      const { data, error } = await asUser(ctx, async () => (await createUserClient()).from("tasks").update(patch).eq("id", t.id).select(TASK_COLUMNS).single());
      if (error || !data) return fail("Ärendet kunde inte sparas.");
      const [info] = await describe(ctx, [data as TaskRow]);
      return ok(`${info.key} uppdaterat: ${changed.join(", ")}.`, info);
    },
  },

  {
    name: "add_comment",
    description: "Skriver en kommentar på ett ärende (i användarens namn). De som följer ärendet får en notis.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Nyckel (HIL-12), id eller del av titeln" },
        text: { type: "string", description: "Kommentaren" },
      },
      required: ["task", "text"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const input = str(args.task);
      const text = str(args.text)?.slice(0, 10000);
      if (!input || !text) return fail("Ange ärende och text.");
      const res = await resolveTask(ctx, input);
      if ("error" in res) return res.error;
      const { error } = await asUser(ctx, async () => (await createUserClient()).from("task_comments").insert({ task_id: res.found.id, author_id: ctx.userId, body: text }));
      if (error) return fail("Kommentaren kunde inte sparas.");
      const [info] = await describe(ctx, [res.found]);
      return ok(`Kommentaren är sparad på ${info.key} ”${res.found.title}”.`);
    },
  },

  // -------------------------------------------------------------------------
  // Veckoplan, inbox och frånvaro
  // -------------------------------------------------------------------------

  {
    name: "my_schedule",
    description:
      "Min veckoplan: planerade ärenden, möten i Google Kalender (om kopplad), min frånvaro och vilka kollegor som är lediga. Standard: innevarande vecka.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Från och med YYYY-MM-DD (standard: veckans måndag)" },
        to: { type: "string", description: "Till och med YYYY-MM-DD (standard: veckans söndag)" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      const from = str(args.from) ?? mondayOf(todayFor(ctx));
      const to = str(args.to) ?? addDaysISO(from, 6);
      if (!isValidDate(from) || !isValidDate(to) || to < from) return fail("Ange datum som YYYY-MM-DD, med to efter from.");
      if (addDaysISO(from, 62) < to) return fail("Välj högst två månader åt gången.");
      const range = { from: dayRangeUtc(from, ctx.timeZone).from, to: dayRangeUtc(to, ctx.timeZone).to };
      const [{ data: tasks }, { data: away }, { data: mine }, events] = await Promise.all([
        ctx.db
          .from("tasks")
          .select(`${TASK_COLUMNS}, scheduled_date, start_at, end_at, is_event`)
          .eq("assignee_id", ctx.userId)
          .or(`and(scheduled_date.gte.${from},scheduled_date.lte.${to}),and(start_at.gte.${range.from},start_at.lt.${range.to})`)
          .order("scheduled_date")
          .limit(200),
        ctx.isCustomer
          ? Promise.resolve({ data: [] as { user_id: string; kind: string; start_date: string; end_date: string }[] })
          : ctx.db
              .from("absence_requests")
              .select("user_id, kind, start_date, end_date")
              .eq("status", "approved")
              .in("kind", ["semester", "ledighet", "foraldraledighet"])
              .neq("user_id", ctx.userId)
              .lte("start_date", to)
              .gte("end_date", from),
        ctx.db
          .from("absence_requests")
          .select("kind, start_date, end_date, status, hours_per_day")
          .eq("user_id", ctx.userId)
          .neq("status", "rejected")
          .lte("start_date", to)
          .gte("end_date", from),
        calendarEvents(ctx, range.from, range.to),
      ]);
      const rows = (tasks ?? []) as (TaskRow & { scheduled_date: string | null; start_at: string | null; end_at: string | null; is_event: boolean })[];
      const described = await describe(ctx, rows);
      const names = await peopleMap(ctx, (away ?? []).map((a) => a.user_id));
      return ok(`Din plan ${from} – ${to}.`, {
        planned: rows.map((t, i) => ({
          ...described[i],
          day: t.scheduled_date ?? (t.start_at ? dateIn(t.start_at, ctx.timeZone) : null),
          time: t.start_at ? `${clockIn(t.start_at, ctx.timeZone)}–${t.end_at ? clockIn(t.end_at, ctx.timeZone) : ""}` : null,
          kind: t.is_event ? "händelse" : "ärende",
        })),
        meetings: events,
        my_absence: (mine ?? []).map((a) => ({ kind: a.kind, from: a.start_date, to: a.end_date, status: a.status === "approved" ? "godkänd" : "väntar" })),
        colleagues_away: (away ?? []).map((a) => ({ person: names.get(a.user_id) ?? "Okänd", kind: a.kind, from: a.start_date, to: a.end_date })),
      });
    },
  },

  {
    name: "my_inbox",
    description:
      "Mina notiser i Inbox (tilldelningar, kommentarer, omnämnanden, frånvaro, support m.m.), olästa först. Kan även markera dem som lästa.",
    inputSchema: {
      type: "object",
      properties: {
        mark_read: { type: "boolean", description: "Markera alla olästa som lästa efteråt" },
        all: { type: "boolean", description: "Ta med lästa notiser (senaste 30)" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      let q = ctx.db
        .from("notifications")
        .select("id, type, title, body, created_at, read_at, task_id, project_id, actor_id")
        .eq("user_id", ctx.userId)
        .order("created_at", { ascending: false })
        .limit(30);
      if (args.all !== true) q = q.is("read_at", null);
      const { data, error } = await q;
      if (error) return fail("Notiserna kunde inte hämtas.");
      const rows = data ?? [];
      const people = await peopleMap(ctx, rows.map((n) => n.actor_id as string | null));
      const taskIds = rows.map((n) => n.task_id as string | null).filter((x): x is string => Boolean(x));
      const { data: taskRows } = taskIds.length ? await ctx.db.from("tasks").select(TASK_COLUMNS).in("id", taskIds) : { data: [] };
      const projects = await projectMap(ctx, (taskRows ?? []).map((t) => (t as TaskRow).project_id));
      const keyOf = new Map((taskRows ?? []).map((t) => [(t as TaskRow).id, taskKey(t as TaskRow, projects)]));
      if (args.mark_read === true) {
        await ctx.db.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", ctx.userId).is("read_at", null);
      }
      const unread = rows.filter((n) => !n.read_at).length;
      if (!rows.length) return ok("Inga olästa notiser.");
      return ok(`${unread} olästa notiser${args.mark_read === true && unread ? " (nu markerade som lästa)" : ""}.`, rows.map((n) => ({
        title: n.title,
        text: n.body,
        from: n.actor_id ? (people.get(n.actor_id as string) ?? null) : null,
        task: n.task_id ? (keyOf.get(n.task_id as string) ?? null) : null,
        at: n.created_at,
        unread: !n.read_at,
      })));
    },
  },

  {
    name: "who_is_away",
    description: "Vilka kollegor som är lediga (semester, ledighet, föräldraledighet) under en period. Standard: i dag.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD (standard: i dag)" },
        to: { type: "string", description: "YYYY-MM-DD (standard: samma som from)" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail("Det här finns bara för teamet.");
      const from = str(args.from) ?? todayFor(ctx);
      const to = str(args.to) ?? from;
      if (!isValidDate(from) || !isValidDate(to) || to < from) return fail("Ange datum som YYYY-MM-DD.");
      const { data, error } = await ctx.db
        .from("absence_requests")
        .select("user_id, kind, start_date, end_date")
        .eq("status", "approved")
        .in("kind", ["semester", "ledighet", "foraldraledighet"])
        .lte("start_date", to)
        .gte("end_date", from)
        .order("start_date");
      if (error) return fail("Frånvaron kunde inte hämtas.");
      const { data: people } = data?.length
        ? await ctx.db.from("profiles").select("id, full_name, email, active").in("id", data.map((a) => a.user_id))
        : { data: [] };
      const name = new Map((people ?? []).filter((p) => p.active !== false).map((p) => [p.id, p.full_name || p.email]));
      const rows = (data ?? []).filter((a) => name.has(a.user_id));
      if (!rows.length) return ok(`Ingen är ledig ${from === to ? from : `${from} – ${to}`}.`);
      return ok(`${rows.length} ledigheter ${from === to ? from : `${from} – ${to}`}.`, rows.map((a) => ({ person: name.get(a.user_id), kind: a.kind, from: a.start_date, to: a.end_date })));
    },
  },

  {
    name: "my_absence",
    description: "Min frånvaro (kommande och väntande ansökningar) och hur många semesterdagar jag har kvar i nuvarande semesterperiod.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(ctx) {
      if (ctx.isCustomer) return fail("Det här finns bara för teamet.");
      const today = todayFor(ctx);
      const [{ data: settings }, { data: profile }, { data: rows }] = await Promise.all([
        ctx.db.from("app_settings").select("vacation_year_start_month").eq("id", 1).maybeSingle(),
        ctx.db.from("profiles").select("vacation_days").eq("id", ctx.userId).maybeSingle(),
        ctx.db
          .from("absence_requests")
          .select("kind, start_date, end_date, status, note, hours_per_day")
          .eq("user_id", ctx.userId)
          .gte("end_date", today)
          .order("start_date")
          .limit(50),
      ]);
      const m = Number(settings?.vacation_year_start_month ?? 4);
      const [y, mo] = today.split("-").map(Number);
      const startYear = mo < m ? y - 1 : y;
      const periodStart = `${startYear}-${String(m).padStart(2, "0")}-01`;
      const periodEnd = addDaysISO(`${startYear + 1}-${String(m).padStart(2, "0")}-01`, -1);
      const { data: used } = await ctx.db.rpc("vacation_days_used_in", { p_user: ctx.userId, p_from: periodStart, p_to: periodEnd });
      const total = profile?.vacation_days == null ? null : Number(profile.vacation_days);
      const usedDays = typeof used === "number" ? used : used == null ? null : Number(used);
      return ok("Din frånvaro.", {
        vacation: {
          period: `${periodStart} – ${periodEnd}`,
          days_total: total,
          days_used: usedDays,
          days_left: total != null && usedDays != null ? total - usedDays : null,
        },
        upcoming: (rows ?? []).map((a) => ({
          kind: a.kind,
          from: a.start_date,
          to: a.end_date,
          status: a.status === "approved" ? "godkänd" : a.status === "rejected" ? "nekad" : "väntar på godkännande",
          note: a.note ?? undefined,
        })),
      });
    },
  },

  // -------------------------------------------------------------------------
  // Kunden: sprintar, epics, releaser, dokument och anteckningar
  // -------------------------------------------------------------------------

  {
    name: "project_overview",
    description:
      "Översikt över en kund/ett projekt: arbetssätt, pågående och planerade sprintar med framsteg, epics, kommande releaser, medlemmar, länkade dokument, anteckningar och antal öppna ärenden.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "Namn, nyckel (HIL) eller id" } },
      required: ["project"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const input = str(args.project);
      if (!input) return fail("Ange vilket projekt.");
      const res = await resolveProject(ctx, input);
      if ("error" in res) return res.error;
      const p = res.found;
      const [{ data: proj }, { data: sprints }, { data: epics }, { data: releases }, { data: members }, { data: docs }, { data: tasks }, notes] =
        await Promise.all([
          ctx.db.from("projects").select("status, work_mode, project_manager_id, billable, support_enabled").eq("id", p.id).maybeSingle(),
          ctx.isCustomer && !ctx.memberProjectIds.includes(p.id)
            ? Promise.resolve({ data: [] })
            : ctx.db.from("sprints").select("id, name, status, starts_on, ends_on").eq("project_id", p.id).neq("status", "closed").order("starts_on"),
          ctx.db.from("epics").select("id, name").eq("project_id", p.id).order("name"),
          ctx.db.from("releases").select("name, status, release_date").eq("project_id", p.id).order("release_date", { nullsFirst: false }).limit(10),
          ctx.db.from("project_members").select("user_id").eq("project_id", p.id),
          ctx.db.from("project_documents").select("title, url, kind").eq("project_id", p.id).order("created_at"),
          ctx.db.from("tasks").select("status, sprint_id, epic_id, in_backlog, estimate_hours").eq("project_id", p.id).eq("is_event", false).is("parent_id", null).neq("status", "done"),
          visibleNotes(ctx, { projectId: p.id, limit: 10 }),
        ]);
      const open = tasks ?? [];
      const people = await peopleMap(ctx, [...(members ?? []).map((m) => m.user_id as string), (proj?.project_manager_id as string | null) ?? null]);
      return ok(`${p.name}${p.code ? ` (${p.code})` : ""}`, {
        status: proj?.status,
        work_mode: proj?.work_mode === "continuous" ? "löpande (inga sprintar)" : "sprintar",
        billable: proj?.billable !== false,
        support_enabled: proj?.support_enabled !== false,
        project_manager: proj?.project_manager_id ? (people.get(proj.project_manager_id as string) ?? null) : null,
        open_tasks: open.length,
        open_in_backlog: open.filter((t) => (proj?.work_mode === "continuous" ? t.in_backlog : !t.sprint_id)).length,
        sprints: (sprints ?? []).map((s) => {
          const inSprint = open.filter((t) => t.sprint_id === s.id);
          return {
            name: s.name,
            status: s.status === "active" ? "pågår" : "planerad",
            from: s.starts_on,
            to: s.ends_on,
            open_tasks: inSprint.length,
            open_estimate_hours: Math.round(inSprint.reduce((n, t) => n + Number(t.estimate_hours ?? 0), 0) * 10) / 10,
          };
        }),
        epics: (epics ?? []).map((e) => ({ name: e.name, open_tasks: open.filter((t) => t.epic_id === e.id).length })),
        releases: (releases ?? []).map((r) => ({ name: r.name, status: r.status, date: r.release_date })),
        members: (members ?? []).map((m) => people.get(m.user_id as string) ?? "Okänd"),
        documents: (docs ?? []).map((d) => ({ title: d.title, url: d.url })),
        notes,
      });
    },
  },

  {
    name: "notes",
    description:
      "Läser anteckningar jag får se: mina egna, de jag nämns i och de som delats med ett projekt. Kan filtreras på projekt och sökord.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Sökord i texten (valfritt)" },
        project: { type: "string", description: "Bara anteckningar för ett projekt (valfritt)" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      let projectId: string | undefined;
      const projectInput = str(args.project);
      if (projectInput) {
        const res = await resolveProject(ctx, projectInput);
        if ("error" in res) return res.error;
        projectId = res.found.id;
      }
      const list = await visibleNotes(ctx, { projectId, query: str(args.query), limit: 30, full: true });
      if (!list.length) return ok("Inga anteckningar hittades.");
      return ok(`${list.length} anteckningar.`, list);
    },
  },

  {
    name: "create_note",
    description: "Skriver en anteckning. Privat som standard; med project och shared: true syns den för projektets medlemmar under Dokument.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Anteckningen (första raden blir rubrik)" },
        project: { type: "string", description: "Projekt anteckningen hör till (valfritt)" },
        shared: { type: "boolean", description: "Dela med projektet (kräver project)" },
      },
      required: ["text"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const text = str(args.text)?.slice(0, 50000);
      if (!text) return fail("Skriv något i anteckningen.");
      let projectId: string | null = null;
      const projectInput = str(args.project);
      if (projectInput) {
        const res = await resolveProject(ctx, projectInput);
        if ("error" in res) return res.error;
        projectId = res.found.id;
      }
      const shared = args.shared === true && Boolean(projectId);
      const { error } = await ctx.db.from("notes").insert({ author_id: ctx.userId, project_id: projectId, body: text, shared, mentions: [] });
      if (error) return fail("Anteckningen kunde inte sparas.");
      return ok(shared ? "Anteckningen är sparad och delad med projektet." : "Anteckningen är sparad.");
    },
  },

  // -------------------------------------------------------------------------
  // Prospekt, support, allokering och ekonomi
  // -------------------------------------------------------------------------

  {
    name: "prospects",
    description: "Säljtratten (Prospekt): företag med status, värde, ansvarig, nästa steg och uppföljningsdatum. Kan filtreras på status eller namn.",
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["ny", "kontaktad", "mote", "offert", "vunnen", "forlorad"] },
        query: { type: "string", description: "Del av företagsnamnet" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail("Det här finns bara för teamet.");
      let q = ctx.db.from("prospects").select("id, name, status, value, owner_id, next_step, follow_up_on, website, project_id").order("sort_order").limit(200);
      const status = str(args.status);
      if (status) q = q.eq("status", status);
      const query = str(args.query);
      if (query) q = q.ilike("name", likeText(query));
      const { data, error } = await q;
      if (error) return fail("Prospekten kunde inte hämtas.");
      const people = await peopleMap(ctx, (data ?? []).map((p) => p.owner_id as string | null));
      if (!data?.length) return ok("Inga prospekt matchar.");
      return ok(`${data.length} prospekt.`, data.map((p) => ({
        name: p.name,
        status: PROSPECT_LABEL[p.status as string] ?? p.status,
        value_kr: p.value == null ? null : Number(p.value),
        owner: p.owner_id ? (people.get(p.owner_id as string) ?? null) : null,
        next_step: p.next_step,
        follow_up_on: p.follow_up_on,
        website: p.website ?? undefined,
        became_customer: Boolean(p.project_id),
      })));
    },
  },

  {
    name: "update_prospect",
    description:
      "Uppdaterar ett prospekt: status, nästa steg, uppföljningsdatum, värde, och/eller loggar en aktivitet (anteckning, samtal, mejl, möte, offert). Ett loggat möte eller en offert flyttar fram statusen, som i appen.",
    inputSchema: {
      type: "object",
      properties: {
        prospect: { type: "string", description: "Företagets namn (eller del av det)" },
        status: { type: "string", enum: ["ny", "kontaktad", "mote", "offert", "vunnen", "forlorad"] },
        next_step: { type: "string" },
        follow_up_on: { type: "string", description: "YYYY-MM-DD, eller ”ingen”" },
        value_kr: { type: "number" },
        activity: { type: "string", enum: ["anteckning", "samtal", "mejl", "mote", "offert"], description: "Typ av aktivitet att logga" },
        text: { type: "string", description: "Aktivitetens text" },
      },
      required: ["prospect"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail("Det här finns bara för teamet.");
      const name = str(args.prospect);
      if (!name) return fail("Ange vilket prospekt.");
      const { data: hits } = await ctx.db.from("prospects").select("id, name, status").ilike("name", likeText(name)).limit(10);
      const exact = (hits ?? []).filter((p) => p.name.toLowerCase() === name.toLowerCase());
      const list = exact.length ? exact : hits ?? [];
      if (!list.length) return fail(`Hittar inget prospekt ”${name}”.`);
      if (list.length > 1) return fail(`Flera prospekt matchar ”${name}”. Fråga vilket som avses.`, list.map((p) => p.name));
      const p = list[0];
      const row: Record<string, unknown> = {};
      const status = str(args.status);
      if (status) {
        if (!PROSPECT_LABEL[status]) return fail("Okänd status.");
        row.status = status;
      }
      if (typeof args.next_step === "string") row.next_step = args.next_step.trim().slice(0, 500) || null;
      const follow = str(args.follow_up_on);
      if (follow) {
        if (!["ingen", "none"].includes(follow.toLowerCase()) && !isValidDate(follow)) return fail("Datum ska vara YYYY-MM-DD.");
        row.follow_up_on = isValidDate(follow) ? follow : null;
      }
      if (typeof args.value_kr === "number") {
        if (!Number.isFinite(args.value_kr) || args.value_kr < 0) return fail("Värdet ska vara ett belopp i kronor.");
        row.value = Math.round(args.value_kr);
      }
      const kind = str(args.activity);
      const text = str(args.text)?.slice(0, 20000);
      if (kind && !text) return fail("Skriv vad aktiviteten gällde.");
      if (kind) {
        if (!["anteckning", "samtal", "mejl", "mote", "offert"].includes(kind)) return fail("Okänd aktivitet.");
        const { error } = await ctx.db.from("prospect_activities").insert({ prospect_id: p.id, kind, body: text, author_id: ctx.userId });
        if (error) return fail("Aktiviteten kunde inte sparas.");
        // Möte/offert flyttar fram statusen (aldrig bakåt)
        const ahead = kind === "mote" || kind === "offert" ? kind : null;
        if (ahead && !status && PROSPECT_ORDER.indexOf(ahead) > PROSPECT_ORDER.indexOf(p.status as string) && PROSPECT_ORDER.indexOf(p.status as string) < 4) {
          row.status = ahead;
        }
      }
      if (Object.keys(row).length) {
        const { error } = await ctx.db.from("prospects").update(row).eq("id", p.id);
        if (error) return fail("Prospektet kunde inte sparas.");
      }
      if (!kind && !Object.keys(row).length) return fail("Ange vad som ska ändras eller loggas.");
      return ok(`${p.name} är uppdaterat${row.status ? ` (status: ${PROSPECT_LABEL[row.status as string]})` : ""}.`);
    },
  },

  {
    name: "support_queue",
    description: "Öppna supportärenden (Support): typ, ansvarig, status och när svaret ska vara klart (SLA). Bara för teamet.",
    inputSchema: {
      type: "object",
      properties: { mine: { type: "boolean", description: "Bara de som är tilldelade mig" } },
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail("Det här finns bara för teamet.");
      let q = ctx.db
        .from("tasks")
        .select(`${TASK_COLUMNS}, support_type, sla_due_at, created_at`)
        .eq("is_support", true)
        .neq("status", "done")
        .order("sla_due_at", { ascending: true, nullsFirst: false })
        .limit(100);
      if (args.mine === true) q = q.eq("assignee_id", ctx.userId);
      const { data, error } = await q;
      if (error) return fail("Supportärendena kunde inte hämtas.");
      const rows = (data ?? []) as (TaskRow & { support_type: string | null; sla_due_at: string | null; created_at: string })[];
      if (!rows.length) return ok("Inga öppna supportärenden.");
      const described = await describe(ctx, rows);
      const now = Date.now();
      return ok(`${rows.length} öppna supportärenden.`, rows.map((t, i) => ({
        ...described[i],
        type: t.support_type,
        reported: t.created_at,
        sla_due_at: t.sla_due_at,
        overdue: t.sla_due_at ? Date.parse(t.sla_due_at) < now : false,
      })));
    },
  },

  {
    name: "allocation",
    description:
      "Allokering: hur många timmar per vecka som är planerade per projekt. Visar mina egna; admin kan se en annan person eller hela teamet (person: ”alla”).",
    inputSchema: {
      type: "object",
      properties: {
        week: { type: "string", description: "Ett datum i veckan, YYYY-MM-DD (standard: denna vecka)" },
        weeks: { type: "number", description: "Antal veckor framåt (1–12, standard 1)" },
        person: { type: "string", description: "Bara admin: namn, e-post eller ”alla”" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      const start = mondayOf(str(args.week) && isValidDate(str(args.week)!) ? str(args.week)! : todayFor(ctx));
      const weeks = Math.min(12, Math.max(1, Math.round(Number(args.weeks ?? 1)) || 1));
      const end = addDaysISO(start, weeks * 7 - 1);
      let q = ctx.db.from("allocations").select("user_id, project_id, week_start, hours, kind, note").gte("week_start", start).lte("week_start", end).order("week_start");
      const person = str(args.person);
      if (person && !ctx.isAdmin) return fail("Bara admin kan se andras allokering.");
      if (!person) q = q.eq("user_id", ctx.userId);
      else if (!["alla", "all", "teamet"].includes(person.toLowerCase())) {
        const { data: ppl } = await ctx.db.from("profiles").select("id, full_name, email").or(`full_name.ilike.${likeText(person)},email.ilike.${likeText(person)}`).limit(5);
        if (!ppl?.length) return fail(`Hittar ingen ”${person}”.`);
        if (ppl.length > 1) return fail(`Flera matchar ”${person}”.`, ppl.map((p) => p.full_name ?? p.email));
        q = q.eq("user_id", ppl[0].id);
      }
      const { data, error } = await q;
      if (error) return fail("Allokeringen kunde inte hämtas.");
      const rows = data ?? [];
      const [projects, people, { data: caps }] = await Promise.all([
        projectMap(ctx, rows.map((r) => r.project_id as string | null)),
        peopleMap(ctx, rows.map((r) => r.user_id as string)),
        ctx.db.from("profiles").select("id, weekly_capacity").in("id", [...new Set([ctx.userId, ...rows.map((r) => r.user_id as string)])]),
      ]);
      const cap = new Map((caps ?? []).map((c) => [c.id, c.weekly_capacity == null ? null : Number(c.weekly_capacity)]));
      if (!rows.length) return ok(`Ingen allokering ${start} – ${end}.`);
      return ok(`Allokering ${start} – ${end}.`, rows.map((r) => ({
        week: r.week_start,
        person: people.get(r.user_id as string) ?? "Okänd",
        weekly_capacity: cap.get(r.user_id as string) ?? null,
        project: r.project_id ? (projects.get(r.project_id as string)?.name ?? null) : null,
        hours: Number(r.hours),
        kind: r.kind === "block" ? "blockerad tid" : "projekt",
        note: r.note ?? undefined,
      })));
    },
  },

  {
    name: "project_finance",
    description:
      "Ekonomi för en kund: timpris, budget och förbrukning per delprojekt, rapporterade timmar (debiterbara och totalt) och fakturor. Bara admin och projektledare.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Namn, nyckel eller id" },
        from: { type: "string", description: "Tid från och med YYYY-MM-DD (standard: månadens första dag)" },
        to: { type: "string", description: "Tid till och med YYYY-MM-DD (standard: i dag)" },
      },
      required: ["project"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const input = str(args.project);
      if (!input) return fail("Ange vilket projekt.");
      const res = await resolveProject(ctx, input, { anyProject: ctx.isAdmin });
      if ("error" in res) return res.error;
      const p = res.found;
      const { data: proj } = await ctx.db.from("projects").select("hourly_rate, billable, project_manager_id").eq("id", p.id).maybeSingle();
      // Samma regel som can_see_project_money i databasen: admin, kundens projektledare, eller rollen projektledare hos en kund man är med i
      const mayRead = ctx.isAdmin || proj?.project_manager_id === ctx.userId || (ctx.seesAllTasks && ctx.memberProjectIds.includes(p.id));
      if (!mayRead) return fail("Bara admin och projektledare ser ekonomin.");
      const today = todayFor(ctx);
      const from = str(args.from) ?? `${today.slice(0, 8)}01`;
      const to = str(args.to) ?? today;
      if (!isValidDate(from) || !isValidDate(to)) return fail("Ange datum som YYYY-MM-DD.");
      // All godkänd tid hämtas sida för sida, annars kapas den vid 1000 rader och summorna blir för låga
      type TimeRow = { date: string; hours: number; billable: boolean | null; subproject_id: string | null };
      const [{ data: subs }, { data: allTime, error: timeError }, { data: invoices }] = await Promise.all([
        ctx.db.from("subprojects").select("id, name, hourly_rate, budget, active").eq("project_id", p.id).is("deleted_at", null).order("name"),
        fetchAll<TimeRow>((a, b) => ctx.db.from("time_entries").select("date, hours, billable, subproject_id").eq("project_id", p.id).eq("status", "approved").order("id").range(a, b)),
        ctx.db.from("invoices").select("period_start, period_end, status, amount, invoice_date, fortnox_document_number").eq("project_id", p.id).order("period_end", { ascending: false }).limit(12),
      ]);
      if (timeError) return fail("Tiden kunde inte hämtas.");
      const period = allTime.filter((r) => r.date >= from && r.date <= to);
      const rate = proj?.hourly_rate == null ? null : Number(proj.hourly_rate);
      const sumH = (rows: TimeRow[], pred: (r: TimeRow) => boolean = () => true) =>
        Math.round(rows.filter(pred).reduce((n, r) => n + Number(r.hours), 0) * 100) / 100;
      return ok(`Ekonomi för ${p.name}.`, {
        hourly_rate_kr: rate,
        billable_customer: proj?.billable !== false,
        period: `${from} – ${to}`,
        hours_in_period: sumH(period),
        billable_hours_in_period: sumH(period, (r) => r.billable !== false),
        subprojects: (subs ?? []).map((s) => {
          const used = sumH(allTime, (r) => r.subproject_id === s.id);
          const subRate = s.hourly_rate == null ? rate : Number(s.hourly_rate);
          const usedKr = subRate == null ? null : Math.round(sumH(allTime, (r) => r.subproject_id === s.id && r.billable !== false) * subRate);
          return {
            name: s.name,
            active: s.active,
            hourly_rate_kr: subRate,
            budget_kr: s.budget == null ? null : Number(s.budget),
            hours_total: used,
            hours_in_period: sumH(period, (r) => r.subproject_id === s.id),
            used_kr: usedKr,
            budget_left_kr: s.budget == null || usedKr == null ? null : Number(s.budget) - usedKr,
          };
        }),
        invoices: (invoices ?? []).map((i) => ({
          period: `${i.period_start} – ${i.period_end}`,
          status: i.status,
          amount_kr: i.amount == null ? null : Number(i.amount),
          invoice_date: i.invoice_date,
          fortnox_number: i.fortnox_document_number ?? undefined,
        })),
      });
    },
  },

  // -------------------------------------------------------------------------
  // Tidsförslag som väntar på godkännande
  // -------------------------------------------------------------------------

  {
    name: "pending_time",
    description:
      "Min tid som väntar på godkännande (tidsförslag från avbockade möten, snabbuppgifter och ärenden utan projekt). Godkänn med approve_time.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(ctx) {
      const { data, error } = await ctx.db
        .from("time_entries")
        .select("id, date, hours, description, project_id, task_id")
        .eq("user_id", ctx.userId)
        .eq("status", "pending")
        .order("date", { ascending: false })
        .limit(100);
      if (error) return fail("Tiden kunde inte hämtas.");
      if (!data?.length) return ok("Ingen tid väntar på godkännande.");
      const projects = await projectMap(ctx, data.map((e) => e.project_id as string | null));
      return ok(`${data.length} tidsförslag väntar på godkännande.`, data.map((e) => ({
        id: e.id,
        date: e.date,
        hours: Number(e.hours),
        what: e.description,
        project: e.project_id ? (projects.get(e.project_id as string)?.name ?? null) : null,
      })));
    },
  },

  {
    name: "approve_time",
    description:
      "Godkänner ett av mina tidsförslag (id från pending_time) på ett projekt. Projekt krävs, och delprojekt om projektet har flera. Timmar och kommentar kan ändras samtidigt. dismiss: true tar bort förslaget i stället.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Tidsförslagets id" },
        project: { type: "string", description: "Projekt: namn, nyckel eller id" },
        subproject: { type: "string", description: "Delprojekt (namn), om projektet har flera" },
        hours: { type: "number", description: "Timmar i kvartar (valfritt)" },
        note: { type: "string", description: "Kommentar (valfritt)" },
        dismiss: { type: "boolean", description: "Ta bort förslaget i stället för att godkänna" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const id = str(args.id);
      if (!id || !UUID.test(id)) return fail("Ange tidsförslagets id från pending_time.");
      const { data: entry } = await ctx.db.from("time_entries").select("id, project_id, task_id, hours, description, locked").eq("id", id).eq("user_id", ctx.userId).eq("status", "pending").maybeSingle();
      if (!entry) return fail("Hittar inget väntande tidsförslag med det id:t.");
      if (args.dismiss === true) {
        const { error } = await ctx.db.from("time_entries").update({ status: "dismissed" }).eq("id", id);
        return error ? fail("Förslaget kunde inte tas bort.") : ok("Tidsförslaget är borttaget.");
      }
      const projectInput = str(args.project) ?? (entry.project_id as string | null) ?? undefined;
      if (!projectInput) return fail("Ange vilket projekt tiden ska på.");
      const res = await resolveProject(ctx, projectInput, { anyProject: true });
      if ("error" in res) return res.error;
      const project = res.found;
      const hours = args.hours === undefined ? Number(entry.hours) : parseHours(args.hours);
      if (hours === null || hours <= 0 || hours > 24 || Math.round(hours * 4) !== hours * 4) return fail("Timmar ska vara i kvartar, 0.25–24.");
      const [{ data: subs }, { data: proj }] = await Promise.all([
        ctx.db.from("subprojects").select("id, name").eq("project_id", project.id).eq("active", true).is("deleted_at", null),
        ctx.db.from("projects").select("billable").eq("id", project.id).maybeSingle(),
      ]);
      let subprojectId: string | null = null;
      const subInput = str(args.subproject);
      if ((subs ?? []).length === 1) subprojectId = subs![0].id;
      else if ((subs ?? []).length > 1) {
        const hit = subInput ? (subs ?? []).find((s) => s.name.toLowerCase() === subInput.toLowerCase()) ?? (subs ?? []).find((s) => s.name.toLowerCase().includes(subInput.toLowerCase())) : undefined;
        if (!hit) return fail(`${project.name} har flera delprojekt – ange vilket.`, (subs ?? []).map((s) => s.name));
        subprojectId = hit.id;
      }
      // Byts projektet får ärendet bara följa med om det hör dit. Titeln blir annars kommentar, så att det syns vad tiden gäller
      let taskId = entry.task_id as string | null;
      let description = str(args.note)?.slice(0, 500) ?? (entry.description as string | null);
      if (taskId && project.id !== entry.project_id) {
        const { data: task, error: taskError } = await ctx.db.from("tasks").select("project_id, title").eq("id", taskId).maybeSingle();
        if (taskError) return fail("Tiden kunde inte godkännas.");
        // Egna ärenden utan kund får ligga kvar, som i appen
        if (!task || (task.project_id && task.project_id !== project.id)) {
          taskId = null;
          description ||= task ? String(task.title).slice(0, 500) : null;
        }
      }
      const { error } = await ctx.db
        .from("time_entries")
        .update({
          project_id: project.id,
          task_id: taskId,
          subproject_id: subprojectId,
          hours,
          description,
          billable: proj?.billable !== false,
          status: "approved",
        })
        .eq("id", id)
        .eq("user_id", ctx.userId);
      if (error) return fail("Tiden kunde inte godkännas.");
      return ok(`Godkänt: ${hours} h på ${project.name}.`);
    },
  },

  // =========================================================================
  // Allt användaren får göra i appen. Verktygen nedan kör appens egna funktioner
  // som användaren (asUser), så samma behörigheter, regler och notiser gäller.
  // =========================================================================

  {
    name: "create_customer",
    description: "Skapar en ny kund (bara admin). Nyckeln (2–3 versaler/siffror, t.ex. ACM) används i ärendenummer. Arbetssätt blir Löpande; du blir projektledare.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" }, code: { type: "string", description: "Nyckel, 2–3 tecken, t.ex. ACM" } },
      required: ["name", "code"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const name = str(args.name)?.slice(0, 200);
      const code = str(args.code)?.toUpperCase();
      if (!name) return fail("Ange kundens namn.");
      if (!code || !/^[A-Z][A-Z0-9]{1,2}$/.test(code)) return fail("Nyckeln ska vara 2–3 tecken, versaler och siffror, och börja med en bokstav.");
      if (!ctx.isAdmin) return fail("Bara admin kan skapa kunder.");
      return asUser(ctx, async () => {
        const supabase = await createUserClient();
        const id = crypto.randomUUID();
        const { error } = await supabase.from("projects").insert({ id, name, code, project_manager_id: ctx.userId, work_mode: "continuous" });
        if (error) return fail(error.code === "23505" ? `Nyckeln ${code} används redan av en annan kund.` : "Kunden kunde inte skapas.");
        revalidatePath("/kunder", "layout");
        return ok(`Kunden ${name} (${code}) är skapad.`, { id, url: `/kunder/${id}` });
      });
    },
  },

  {
    name: "update_customer",
    description:
      "Ändrar en kunds inställningar: namn, nyckel, status (aktivt/pausat), debiterbar, support (kunden har Support-fliken och kan skapa ärenden), arbetssätt (sprint/continuous), timpris och projektledare. Inställningarna kräver admin; namnet kan medlemmar byta.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Kundens namn, nyckel eller id" },
        name: { type: "string" },
        code: { type: "string" },
        status: { type: "string", enum: ["aktivt", "pausat"] },
        billable: { type: "boolean" },
        support_enabled: { type: "boolean", description: "Kunden och dess personer har Support-fliken och kan skapa supportärenden" },
        work_mode: { type: "string", enum: ["sprint", "continuous"] },
        hourly_rate: { type: "number", description: "Kr per timme (0 = ta bort)" },
        project_manager: { type: "string", description: "Namn eller e-post" },
      },
      required: ["project"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      const patch: Record<string, unknown> = {};
      if (typeof args.billable === "boolean") patch.billable = args.billable;
      if (typeof args.support_enabled === "boolean") patch.support_enabled = args.support_enabled;
      const status = str(args.status);
      if (status) patch.status = status;
      const mode = str(args.work_mode);
      if (mode) patch.work_mode = mode;
      if (typeof args.hourly_rate === "number") patch.hourly_rate = args.hourly_rate === 0 ? null : args.hourly_rate;
      const pm = str(args.project_manager);
      if (pm) {
        const person = await resolvePerson(ctx, pm);
        if ("error" in person) return person.error;
        patch.project_manager_id = person.found.id;
      }
      return asUser(ctx, async () => {
        const done: string[] = [];
        const name = str(args.name);
        if (name) {
          const r = await renameProject(p.found.id, name);
          if (r.error) return fail(r.error);
          done.push("namn");
        }
        const code = str(args.code);
        if (code) {
          const r = await updateProjectCode(p.found.id, code);
          if (r.error) return fail(r.error);
          done.push("nyckel");
        }
        if (Object.keys(patch).length) {
          const r = await updateProjectSettings(p.found.id, patch as Parameters<typeof updateProjectSettings>[1]);
          if (r.error) return fail(r.error);
          done.push(...Object.keys(patch));
        }
        if (!done.length) return fail("Ange vad som ska ändras.");
        return ok(`${p.found.name} är uppdaterad (${done.join(", ")}).`);
      });
    },
  },

  {
    name: "customer_member",
    description: "Lägger till eller tar bort en person som medlem hos en kund.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        person: { type: "string", description: "Namn eller e-post" },
        remove: { type: "boolean", description: "true = ta bort" },
      },
      required: ["project", "person"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      const person = await resolvePerson(ctx, str(args.person) ?? "", { includeCustomers: true });
      if ("error" in person) return person.error;
      return asUser(ctx, async () => {
        const r = args.remove === true ? await removeProjectMember(p.found.id, person.found.id) : await addProjectMember(p.found.id, person.found.id);
        if (r.error) return fail(r.error);
        return ok(`${person.found.name} är ${args.remove === true ? "borttagen från" : "medlem i"} ${p.found.name}.`);
      });
    },
  },

  {
    name: "subproject",
    description:
      "Skapar eller ändrar ett delprojekt (det tid rapporteras på) hos en kund: namn, aktivt, timpris och budget i kronor. Bara admin.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Kunden" },
        subproject: { type: "string", description: "Delprojektets namn (finns det inte skapas det)" },
        new_name: { type: "string" },
        active: { type: "boolean" },
        hourly_rate: { type: "number", description: "0 = samma som kunden" },
        budget: { type: "number", description: "Kronor, 0 = ingen budget" },
      },
      required: ["project", "subproject"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      const name = str(args.subproject)!;
      return asUser(ctx, async () => {
        const db = await createUserClient();
        const find = async () =>
          (await db.from("subprojects").select("id, name").eq("project_id", p.found.id).is("deleted_at", null).ilike("name", likeText(name))).data?.find(
            (s) => s.name.toLowerCase() === name.toLowerCase(), // hela namnet, så att "Webb" inte ändrar "Webbplats"
          );
        let sub = await find();
        let created = false;
        if (!sub) {
          const r = await createSubproject(p.found.id, name);
          if (r.error) return fail(r.error);
          sub = await find();
          created = true;
        }
        if (!sub) return fail("Delprojektet hittades inte.");
        const change: { name?: string; active?: boolean; hourly_rate?: number | null; budget?: number | null } = {};
        if (str(args.new_name)) change.name = str(args.new_name);
        if (typeof args.active === "boolean") change.active = args.active;
        if (typeof args.hourly_rate === "number") change.hourly_rate = args.hourly_rate || null;
        if (typeof args.budget === "number") change.budget = args.budget || null;
        if (Object.keys(change).length) {
          const r = await updateSubproject(p.found.id, sub.id, change);
          if (r.error) return fail(r.error);
        }
        return ok(`Delprojektet ${change.name ?? sub.name} hos ${p.found.name} är ${created ? "skapat" : "uppdaterat"}.`);
      });
    },
  },

  {
    name: "add_customer_link",
    description: "Lägger till en länk (t.ex. Figma, Google-dokument) under Dokument hos en kund.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string" }, title: { type: "string" }, url: { type: "string", description: "https://…" } },
      required: ["project", "title", "url"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      return asUser(ctx, async () => {
        const r = await addProjectDocument(p.found.id, str(args.title) ?? "", str(args.url) ?? "");
        return r.error ? fail(r.error) : ok(`Länken är tillagd hos ${p.found.name}.`);
      });
    },
  },

  // ---------------------------------------------------------------- ärenden

  {
    name: "delete_task",
    description: "Tar bort ett ärende.",
    inputSchema: { type: "object", properties: { task: { type: "string" } }, required: ["task"], additionalProperties: false },
    async run(ctx, args) {
      const t = await taskArg(ctx, args.task);
      if ("error" in t) return t.error;
      if (ctx.isCustomer && t.found.is_support) return fail(CUSTOMER_SUPPORT_DELETE);
      return asUser(ctx, async () => {
        const r = await deleteTask(t.found.id);
        return r.error ? fail(r.error) : ok(`”${t.found.title}” är borttaget.`);
      });
    },
  },

  {
    name: "add_subtask",
    description: "Skapar en deluppgift under ett ärende.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Huvudärendet" },
        title: { type: "string" },
        assignee: { type: "string", description: "Namn, e-post eller ”jag” (valfritt)" },
        estimate_hours: { type: "number" },
      },
      required: ["task", "title"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const t = await taskArg(ctx, args.task);
      if ("error" in t) return t.error;
      let assignee: string | null = null;
      const a = str(args.assignee);
      if (a) {
        const person = await resolvePerson(ctx, a);
        if ("error" in person) return person.error;
        assignee = person.found.id;
      }
      if (!(await mayAssign(ctx, t.found.project_id, assignee))) return fail(CUSTOMER_ASSIGNEE);
      return asUser(ctx, async () => {
        const r = await createSubtask(t.found.id, {
          title: str(args.title) ?? "",
          assignee_id: assignee,
          estimate_hours: typeof args.estimate_hours === "number" ? args.estimate_hours : null,
        });
        return r.error ? fail(r.error) : ok(`Deluppgiften är skapad under ”${t.found.title}”.`, r.task);
      });
    },
  },

  {
    name: "checklist",
    description: "Checklistan på ett ärende: lägg till en punkt, bocka av/av-bocka en punkt eller ta bort den.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string" },
        add: { type: "string", description: "Ny punkt" },
        item: { type: "string", description: "Befintlig punkt (del av texten)" },
        done: { type: "boolean", description: "Bocka av (true) eller av (false) punkten" },
        remove: { type: "boolean", description: "Ta bort punkten" },
      },
      required: ["task"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const t = await taskArg(ctx, args.task);
      if ("error" in t) return t.error;
      return asUser(ctx, async () => {
        const add = str(args.add);
        if (add) {
          const r = await addChecklistItem(t.found.id, add);
          return r.error ? fail(r.error) : ok(`Punkten är tillagd på ”${t.found.title}”.`);
        }
        const q = str(args.item)?.toLowerCase();
        if (!q) return fail("Ange add eller item.");
        const db = await createUserClient();
        const { data: items } = await db.from("task_checklist_items").select("id, text").eq("task_id", t.found.id);
        const hits = (items ?? []).filter((i) => String(i.text).toLowerCase().includes(q));
        if (hits.length !== 1) return fail(hits.length ? "Flera punkter matchar – var mer exakt." : "Hittar ingen sådan punkt.", (items ?? []).map((i) => i.text));
        const r = args.remove === true ? await deleteChecklistItem(hits[0].id) : await updateChecklistItem(hits[0].id, { done: args.done !== false });
        return r.error ? fail(r.error) : ok("Checklistan är uppdaterad.");
      });
    },
  },

  {
    name: "epic",
    description: "Skapar en epic hos en kund, eller byter namn/färg på en befintlig.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        name: { type: "string", description: "Epicens namn (finns den inte skapas den)" },
        new_name: { type: "string" },
        color: { type: "string", enum: ["gray", "blue", "teal", "green", "yellow", "orange", "red", "pink", "purple"] },
      },
      required: ["project", "name"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      const name = str(args.name)!;
      const color = str(args.color) as EpicColor | undefined;
      return asUser(ctx, async () => {
        const db = await createUserClient();
        const { data: epics } = await db.from("epics").select("id, name").eq("project_id", p.found.id).ilike("name", likeText(name));
        const hit = epics?.find((e) => e.name.toLowerCase() === name.toLowerCase());
        if (!hit) {
          const r = await createEpic(p.found.id, name, color ?? "yellow");
          return r.error ? fail(r.error) : ok(`Epicen ${name} är skapad hos ${p.found.name}.`);
        }
        const r = await updateEpic(hit.id, { ...(str(args.new_name) && { name: str(args.new_name) }), ...(color && { color }) });
        return r.error ? fail(r.error) : ok("Epicen är uppdaterad.");
      });
    },
  },

  {
    name: "plan_task",
    description:
      "Flyttar ett ärende: till en sprint (namn, ”aktiv” eller ”nästa”), till backloggen, eller till brädet (löpande kunder). Kan också koppla det till en release.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string" },
        to: { type: "string", description: "Sprintens namn, ”aktiv”, ”nästa”, ”backlog” eller ”brädet”" },
        release: { type: "string", description: "Releasens namn, eller ”ingen”" },
      },
      required: ["task"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail(CUSTOMER_PLANNING);
      const t = await taskArg(ctx, args.task);
      if ("error" in t) return t.error;
      const projectId = t.found.project_id;
      if (!projectId) return fail("Ärenden utan kund kan inte planeras i sprint eller backlog.");
      return asUser(ctx, async () => {
        const db = await createUserClient();
        const done: string[] = [];
        const to = str(args.to)?.toLowerCase();
        if (to) {
          const { data: proj } = await db.from("projects").select("work_mode").eq("id", projectId).maybeSingle();
          let r: { error?: string };
          if (to === "backlog" || to === "brädet" || to === "bradet" || to === "board") {
            const toBacklog = to === "backlog";
            r = proj?.work_mode === "continuous" ? await setTaskBacklog(projectId, t.found.id, toBacklog) : toBacklog ? await setTaskSprint(projectId, t.found.id, null) : { error: "Kunden arbetar i sprintar – ange en sprint." };
          } else {
            const { data: sprints } = await db.from("sprints").select("id, name, status, starts_on").eq("project_id", projectId).neq("status", "closed").order("starts_on");
            const list = sprints ?? [];
            const s =
              to === "aktiv" || to === "active" ? list.find((x) => x.status === "active")
              : to === "nästa" || to === "next" ? list.find((x) => x.status !== "active")
              : list.find((x) => x.name.toLowerCase() === to) ?? list.find((x) => x.name.toLowerCase().includes(to));
            if (!s) return fail("Hittar ingen sådan sprint.", list.map((x) => x.name));
            r = await setTaskSprint(projectId, t.found.id, s.id);
          }
          if (r.error) return fail(r.error);
          done.push(`flyttat till ${to}`);
        }
        const rel = str(args.release);
        if (rel) {
          let releaseId: string | null = null;
          if (!["ingen", "none"].includes(rel.toLowerCase())) {
            const { data: rels } = await db.from("releases").select("id, name").eq("project_id", projectId).ilike("name", likeText(rel));
            if (rels?.length !== 1) return fail(rels?.length ? "Flera releaser matchar." : "Hittar ingen sådan release.");
            releaseId = rels[0].id;
          }
          const r = await setTaskRelease(t.found.id, releaseId);
          if (r.error) return fail(r.error);
          done.push(releaseId ? `kopplat till ${rel}` : "release borttagen");
        }
        if (!done.length) return fail("Ange to eller release.");
        return ok(`”${t.found.title}”: ${done.join(", ")}.`);
      });
    },
  },

  {
    name: "watch_task",
    description: "Börja eller sluta följa ett ärende (notiser vid ändringar och kommentarer).",
    inputSchema: {
      type: "object",
      properties: { task: { type: "string" }, watch: { type: "boolean" } },
      required: ["task", "watch"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const t = await taskArg(ctx, args.task);
      if ("error" in t) return t.error;
      return asUser(ctx, async () => {
        const r = await setTaskWatching(t.found.id, args.watch === true);
        return r.error ? fail(r.error) : ok(args.watch === true ? "Du följer ärendet." : "Du följer inte längre ärendet.");
      });
    },
  },

  {
    name: "link_tasks",
    description: "Länkar två ärenden till varandra (eller tar bort länken).",
    inputSchema: {
      type: "object",
      properties: { task: { type: "string" }, other: { type: "string" }, remove: { type: "boolean" } },
      required: ["task", "other"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const a = await taskArg(ctx, args.task);
      if ("error" in a) return a.error;
      const b = await taskArg(ctx, args.other);
      if ("error" in b) return b.error;
      return asUser(ctx, async () => {
        const r = args.remove === true ? await unlinkTasks(a.found.id, b.found.id) : await linkTasks(a.found.id, b.found.id);
        return r.error ? fail(r.error) : ok(args.remove === true ? "Länken är borttagen." : "Ärendena är länkade.");
      });
    },
  },

  // ---------------------------------------------------------------- sprintar och releaser

  {
    name: "sprint",
    description:
      "Sprintar hos en kund: planera nästa sprint (plan), starta en sprint (start – en planerad sprint med samma namn startas, annars en ny) eller stänga den pågående (close). Klart arkiveras, oavslutat ligger kvar.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        action: { type: "string", enum: ["plan", "start", "close"] },
        name: { type: "string", description: "Sprintens namn (plan/start)" },
        ends_on: { type: "string", description: "Slutdatum YYYY-MM-DD (valfritt)" },
      },
      required: ["project", "action"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      const action = str(args.action);
      const name = str(args.name);
      const ends = str(args.ends_on) ?? null;
      if (ends && !isValidDate(ends)) return fail("Slutdatum ska vara YYYY-MM-DD.");
      return asUser(ctx, async () => {
        const db = await createUserClient();
        const { data: sprints } = await db.from("sprints").select("id, name, status").eq("project_id", p.found.id).neq("status", "closed");
        if (action === "close") {
          const active = (sprints ?? []).find((s) => s.status === "active");
          if (!active) return fail(`${p.found.name} har ingen pågående sprint.`);
          const r = await closeSprint(active.id);
          return r.error ? fail(r.error) : ok(`${active.name} är stängd.`);
        }
        if (!name) return fail("Ge sprinten ett namn.");
        if (action === "plan") {
          const r = await planNextSprint(p.found.id, name, ends);
          return r.error ? fail(r.error) : ok(`${name} är planerad hos ${p.found.name}.`);
        }
        const planned = (sprints ?? []).find((s) => s.status !== "active" && s.name.toLowerCase() === name.toLowerCase());
        const r = await startSprint(p.found.id, name, ends, planned?.id);
        return r.error ? fail(r.error) : ok(`${name} har startat hos ${p.found.name}.`);
      });
    },
  },

  {
    name: "release",
    description:
      "Releaser hos en kund: skapa en (create), ändra namn/datum/beskrivning (update), markera som släppt (released) eller hämta en direktlänk till releasen (link – för teamet och kundens inloggade användare). Lägg ärenden i en release med run_action setTaskRelease.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        action: { type: "string", enum: ["create", "update", "released", "link"] },
        name: { type: "string" },
        new_name: { type: "string" },
        release_date: { type: "string", description: "YYYY-MM-DD" },
        description: { type: "string" },
      },
      required: ["project", "action", "name"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      const name = str(args.name)!;
      const date = str(args.release_date);
      if (date && !isValidDate(date)) return fail("Datum ska vara YYYY-MM-DD.");
      return asUser(ctx, async () => {
        if (args.action === "create") {
          const r = await createRelease(p.found.id, { name, release_date: date ?? null, description: str(args.description) ?? null });
          return r.error ? fail(r.error) : ok(`Releasen ${name} är skapad.`);
        }
        const db = await createUserClient();
        const { data: rels } = await db.from("releases").select("id, name").eq("project_id", p.found.id).ilike("name", likeText(name));
        if (rels?.length !== 1) return fail(rels?.length ? "Flera releaser matchar." : "Hittar ingen sådan release.");
        if (args.action === "link") {
          const url = `${await appOriginForLinks()}/kunder/${p.found.id}?flik=releaser&release=${rels[0].id}`;
          return ok(`Direktlänk till ${rels[0].name} (kunden ser den när hen är inloggad): ${url}`, { url });
        }
        const r =
          args.action === "released"
            ? await markReleased(rels[0].id)
            : await updateRelease(rels[0].id, {
                ...(str(args.new_name) && { name: str(args.new_name) }),
                ...(date && { release_date: date }),
                ...(typeof args.description === "string" && { description: args.description }),
              });
        return r.error ? fail(r.error) : ok(`${rels[0].name} är uppdaterad.`);
      });
    },
  },

  // ---------------------------------------------------------------- frånvaro

  {
    name: "request_absence",
    description:
      "Ansöker om frånvaro: semester, ledighet, foraldraledighet, vab eller sjuk. hours_per_day för del av dag. Sjukdom och VAB registreras direkt, annat väntar på godkännande.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["semester", "ledighet", "foraldraledighet", "vab", "sjuk"] },
        from: { type: "string", description: "YYYY-MM-DD" },
        to: { type: "string", description: "YYYY-MM-DD (samma som from för en dag)" },
        hours_per_day: { type: "number" },
        note: { type: "string" },
      },
      required: ["kind", "from"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const from = str(args.from) ?? "";
      return asUser(ctx, async () => {
        const r = await requestAbsence({
          kind: str(args.kind) as AbsenceKind,
          startDate: from,
          endDate: str(args.to) ?? from,
          hoursPerDay: typeof args.hours_per_day === "number" ? args.hours_per_day : null,
          note: str(args.note) ?? "",
        });
        return r.error ? fail(r.error) : ok("Frånvaron är registrerad.");
      });
    },
  },

  {
    name: "manage_absence",
    description:
      "Avbokar min frånvaro (cancel, ange startdatum), eller – för den som godkänner – godkänner/nekar en kollegas ansökan (approve/reject, ange person och startdatum). Utan action listas ansökningar som väntar.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["cancel", "approve", "reject"] },
        from: { type: "string", description: "Frånvarons startdatum YYYY-MM-DD" },
        person: { type: "string", description: "Vems ansökan (approve/reject)" },
        reason: { type: "string", description: "Motivering vid nej" },
      },
      additionalProperties: false,
    },
    async run(ctx, args) {
      const action = str(args.action);
      return asUser(ctx, async () => {
        const db = await createUserClient();
        if (!action) {
          const { data } = await db.from("absence_requests").select("user_id, kind, start_date, end_date, note").eq("status", "pending").order("start_date");
          const names = await peopleMap(ctx, (data ?? []).map((a) => a.user_id));
          return ok(`${data?.length ?? 0} ansökningar väntar.`, (data ?? []).map((a) => ({ person: names.get(a.user_id), kind: a.kind, from: a.start_date, to: a.end_date, note: a.note })));
        }
        const from = str(args.from);
        if (!from || !isValidDate(from)) return fail("Ange startdatum YYYY-MM-DD.");
        let userId = ctx.userId;
        if (action !== "cancel") {
          const person = await resolvePerson(ctx, str(args.person) ?? "");
          if ("error" in person) return person.error;
          userId = person.found.id;
        }
        const { data: rows } = await db.from("absence_requests").select("id").eq("user_id", userId).eq("start_date", from).neq("status", "rejected");
        if (!rows?.length) return fail("Hittar ingen sådan frånvaro.");
        const r = action === "cancel" ? await cancelAbsence(rows[0].id) : await decideAbsence(rows[0].id, action === "approve", str(args.reason));
        return r.error ? fail(r.error) : ok(action === "cancel" ? "Frånvaron är avbokad." : action === "approve" ? "Godkänt." : "Nekat.");
      });
    },
  },

  // ---------------------------------------------------------------- prospekt

  {
    name: "create_prospect",
    description: "Lägger till ett företag i säljtratten (Prospekt), med valfri kontaktperson.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        status: { type: "string", enum: ["ny", "kontaktad", "mote", "offert", "vunnen", "forlorad"] },
        contact_name: { type: "string" },
        contact_title: { type: "string" },
        contact_email: { type: "string" },
        contact_phone: { type: "string" },
      },
      required: ["name"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      return asUser(ctx, async () => {
        const r = await createProspect(str(args.name) ?? "", (str(args.status) ?? "ny") as ProspectStatus);
        if (r.error || !r.id) return fail(r.error ?? "Prospektet kunde inte skapas.");
        if (str(args.contact_name)) {
          const c = await saveContact(r.id, {
            name: str(args.contact_name)!,
            title: str(args.contact_title) ?? null,
            email: str(args.contact_email) ?? null,
            phone: str(args.contact_phone) ?? null,
          });
          if (c.error) return fail(`Prospektet skapades, men kontakten sparades inte: ${c.error}`);
        }
        return ok(`${str(args.name)} är tillagt i Prospekt.`);
      });
    },
  },

  {
    name: "prospect_to_customer",
    description: "Gör om ett vunnet prospekt till en kund i Hilltop (skapar kunden med namn och nyckel).",
    inputSchema: {
      type: "object",
      properties: {
        prospect: { type: "string" },
        name: { type: "string", description: "Kundens namn (standard: prospektets)" },
        code: { type: "string", description: "Nyckel, 2–3 tecken, t.ex. ACM" },
      },
      required: ["prospect", "code"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      return asUser(ctx, async () => {
        const db = await createUserClient();
        const q = str(args.prospect) ?? "";
        const { data } = await db.from("prospects").select("id, name").ilike("name", likeText(q));
        const exact = (data ?? []).filter((p) => p.name.toLowerCase() === q.toLowerCase());
        const list = exact.length ? exact : (data ?? []);
        if (list.length !== 1) return fail(list.length ? "Flera prospekt matchar." : "Hittar inget sådant prospekt.", list.map((p) => p.name));
        const r = await convertProspect(list[0].id, { name: str(args.name) ?? list[0].name, code: str(args.code) ?? "" });
        return r.error ? fail(r.error) : ok(`${r.projectName ?? list[0].name} är nu kund i Hilltop.`, { id: r.projectId });
      });
    },
  },

  // ---------------------------------------------------------------- tid och allokering

  {
    name: "edit_time",
    description:
      "Ändrar eller tar bort en av mina tidrapporter (id från my_time). Vid ändring: datum, timmar, kommentar, kund, delprojekt eller ärende.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        delete: { type: "boolean" },
        date: { type: "string" },
        hours: { type: "number" },
        comment: { type: "string" },
        project: { type: "string" },
        subproject: { type: "string" },
        task: { type: "string", description: "Ärende, eller ”ingen”" },
      },
      required: ["id"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const id = str(args.id);
      if (!id || !UUID.test(id)) return fail("Ange tidrapportens id från my_time.");
      return asUser(ctx, async () => {
        if (args.delete === true) {
          const r = await deleteTimeEntry(id);
          return r.error ? fail(r.error) : ok("Tidrapporten är borttagen.");
        }
        const db = await createUserClient();
        const { data: e } = await db.from("time_entries").select("date, hours, description, project_id, subproject_id, task_id, work_type_id").eq("id", id).eq("user_id", ctx.userId).maybeSingle();
        if (!e) return fail("Hittar ingen sådan tidrapport.");
        let projectId = e.project_id as string;
        if (str(args.project)) {
          const p = await resolveProject(ctx, str(args.project)!, { anyProject: true });
          if ("error" in p) return p.error;
          projectId = p.found.id;
        }
        let subprojectId = projectId === e.project_id ? (e.subproject_id as string | null) : null;
        if (str(args.subproject)) {
          const { data: subs } = await db.from("subprojects").select("id").eq("project_id", projectId).is("deleted_at", null).ilike("name", likeText(str(args.subproject)!));
          if (subs?.length !== 1) return fail("Hittar inget sådant delprojekt.");
          subprojectId = subs[0].id;
        }
        let taskId = e.task_id as string | null;
        const task = str(args.task);
        if (task) {
          if (["ingen", "none"].includes(task.toLowerCase())) taskId = null;
          else {
            const t = await resolveTask(ctx, task, { anyProject: true });
            if ("error" in t) return t.error;
            taskId = t.found.id;
          }
        }
        const r = await updateTimeEntry(id, {
          date: str(args.date) ?? (e.date as string),
          projectId,
          subprojectId,
          taskId,
          hours: typeof args.hours === "number" ? args.hours : Number(e.hours),
          comment: typeof args.comment === "string" ? args.comment : ((e.description as string | null) ?? ""),
          workTypeId: (e.work_type_id as string | null) ?? null,
        });
        return r.error ? fail(r.error) : ok("Tidrapporten är ändrad.");
      });
    },
  },

  {
    name: "allocate",
    description: "Planerar in timmar per vecka för en person på en kund (Allokering). Admin kan planera andra; annars bara dig själv.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string" },
        weeks: { type: "array", items: { type: "string" }, description: "Ett datum i varje vecka, YYYY-MM-DD" },
        hours_per_week: { type: "number" },
        person: { type: "string", description: "Standard: jag" },
        note: { type: "string" },
      },
      required: ["project", "weeks", "hours_per_week"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const p = await projectArg(ctx, args.project);
      if ("error" in p) return p.error;
      let userId = ctx.userId;
      if (str(args.person)) {
        const person = await resolvePerson(ctx, str(args.person)!);
        if ("error" in person) return person.error;
        userId = person.found.id;
      }
      const weeks = Array.isArray(args.weeks) ? args.weeks.filter((w): w is string => typeof w === "string" && isValidDate(w)).map(mondayOf) : [];
      if (!weeks.length) return fail("Ange minst en vecka som YYYY-MM-DD.");
      return asUser(ctx, async () => {
        const r = await addBlock({ userId, projectId: p.found.id, weeks: [...new Set(weeks)], hoursPerWeek: Number(args.hours_per_week), note: str(args.note) ?? "" });
        return r.error ? fail(r.error) : ok(`${args.hours_per_week} h/vecka på ${p.found.name} är inplanerat (${weeks.length} veckor).`);
      });
    },
  },

  // ---------------------------------------------------------------- anteckningar och snabbuppgifter

  {
    name: "edit_note",
    description: "Ändrar texten i en anteckning, delar/slutar dela den med projektet, eller tar bort den (id från notes).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, text: { type: "string" }, shared: { type: "boolean" }, delete: { type: "boolean" } },
      required: ["id"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const id = str(args.id);
      if (!id || !UUID.test(id)) return fail("Ange anteckningens id från notes.");
      if (ctx.isCustomer && args.shared === true && args.delete !== true && !(await noteHasProject(ctx, id))) return fail(CUSTOMER_NOTE_SHARE);
      return asUser(ctx, async () => {
        if (args.delete === true) {
          const r = await deleteNote(id);
          return r.error ? fail(r.error) : ok("Anteckningen är borttagen.");
        }
        if (typeof args.text === "string") {
          const r = await updateNote(id, args.text, [], []);
          if (r.error) return fail(r.error);
        }
        if (typeof args.shared === "boolean") {
          const r = await setNoteShared(id, args.shared);
          if (r.error) return fail(r.error);
        }
        return ok("Anteckningen är uppdaterad.");
      });
    },
  },

  {
    name: "delete_quick_task",
    description: "Tar bort en snabbuppgift (id eller del av titeln).",
    inputSchema: { type: "object", properties: { quick_task: { type: "string" } }, required: ["quick_task"], additionalProperties: false },
    async run(ctx, args) {
      const q = str(args.quick_task)?.toLowerCase();
      if (!q) return fail("Ange vilken snabbuppgift.");
      const list = await quickTasks(ctx);
      const hits = list.filter((t) => t.id === q || t.title.toLowerCase().includes(q));
      if (hits.length !== 1) return fail(hits.length ? "Flera snabbuppgifter matchar." : "Hittar ingen sådan snabbuppgift.", hits.map((t) => t.title));
      return asUser(ctx, async () => {
        const r = await deleteInboxTodo(hits[0].id);
        return r.error ? fail(r.error) : ok(`”${hits[0].title}” är borttagen.`);
      });
    },
  },

  {
    name: "move_quick_task",
    description: "Flyttar en snabbuppgift i listan i Mitt arbete (id eller del av titeln). place: plats i listan, 1 = överst; utelämna för sist.",
    inputSchema: {
      type: "object",
      properties: { quick_task: { type: "string" }, place: { type: "integer", minimum: 1 } },
      required: ["quick_task"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const q = str(args.quick_task)?.toLowerCase();
      if (!q) return fail("Ange vilken snabbuppgift.");
      const open = await quickTasks(ctx);
      const hits = open.filter((t) => !t.done && (t.id === q || t.title.toLowerCase().includes(q)));
      if (hits.length !== 1) return fail(hits.length ? "Flera snabbuppgifter matchar." : "Hittar ingen sådan öppen snabbuppgift.", hits.map((t) => t.title));
      const rest = open.filter((t) => t.id !== hits[0].id);
      const at = Math.min(typeof args.place === "number" ? Math.max(1, Math.floor(args.place)) - 1 : rest.length, rest.length);
      const before = rest[at - 1]?.position;
      const after = rest[at]?.position;
      const position = before == null ? (after == null ? Number(hits[0].position) : Number(after) - 1) : after == null ? Number(before) + 1 : (Number(before) + Number(after)) / 2;
      return asUser(ctx, async () => {
        const r = await moveInboxTodo(hits[0].id, position);
        return r.error ? fail(r.error) : ok(`”${hits[0].title}” ligger nu på plats ${at + 1} av ${rest.length + 1}.`);
      });
    },
  },

  // ---------------------------------------------------------------- möten

  {
    name: "book_meeting",
    description:
      "Bokar ett möte i din Google Kalender och skickar inbjudan till deltagarna (kräver kopplat Google-konto). Tider i din tidszon.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        date: { type: "string", description: "YYYY-MM-DD" },
        start: { type: "string", description: "HH:MM" },
        end: { type: "string", description: "HH:MM" },
        attendees: { type: "array", items: { type: "string" }, description: "E-postadresser eller namn på kollegor" },
        description: { type: "string" },
        online: { type: "boolean", description: "Google Meet-länk (standard: ja)" },
        location: { type: "string" },
      },
      required: ["title", "date", "start", "end"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const attendees: string[] = [];
      for (const a of Array.isArray(args.attendees) ? args.attendees : []) {
        if (typeof a !== "string") continue;
        if (a.includes("@")) attendees.push(a.trim());
        else {
          const person = await resolvePerson(ctx, a);
          if ("error" in person) return person.error;
          if (person.found.email) attendees.push(person.found.email);
        }
      }
      return asUser(ctx, async () => {
        const r = await sendMeetingInvite({
          title: str(args.title) ?? "",
          date: str(args.date) ?? "",
          start: str(args.start) ?? "",
          end: str(args.end) ?? "",
          attendees,
          description: str(args.description) ?? "",
          online: args.online !== false,
          location: str(args.location) ?? "",
        });
        return r.error ? fail(r.error) : ok(`Mötet är bokat${attendees.length ? " och inbjudan skickad" : ""}.`, { meet: r.meet, link: r.link });
      });
    },
  },

  // ---------------------------------------------------------------- användare (admin)

  {
    name: "manage_user",
    description:
      "Admin: bjuder in en ny användare (invite – anställd eller kund), ändrar roll (admin/medarbetare) eller aktiverar/inaktiverar en användare.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["invite", "role", "active"] },
        email: { type: "string", description: "invite: e-post" },
        full_name: { type: "string" },
        company: { type: "string", description: "invite: företag" },
        user_type: { type: "string", enum: ["anstalld", "kund"] },
        work_role: { type: "string", enum: ["designer", "backend", "frontend", "projektledare"], description: "invite: krävs för anställda" },
        project: { type: "string", description: "invite: kund att lägga till personen i" },
        hidden_nav: { type: "array", items: { type: "string" }, description: "invite (anställd): menyval som personen inte ska se, t.ex. /fakturering, /allokering" },
        person: { type: "string", description: "role/active: namn eller e-post" },
        role: { type: "string", enum: ["admin", "medarbetare"] },
        active: { type: "boolean" },
      },
      required: ["action"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (!ctx.isAdmin) return fail("Bara admin kan hantera användare.");
      return asUser(ctx, async () => {
        if (args.action === "invite") {
          let projectId: string | undefined;
          if (str(args.project)) {
            const p = await projectArg(ctx, args.project);
            if ("error" in p) return p.error;
            projectId = p.found.id;
          }
          const r = await inviteUser({
            email: str(args.email) ?? "",
            fullName: str(args.full_name) ?? "",
            company: str(args.company) ?? "",
            userType: (str(args.user_type) ?? "anstalld") as "anstalld" | "kund",
            role: (str(args.role) ?? "medarbetare") as "admin" | "medarbetare",
            projectId,
            workRole: str(args.work_role) as WorkRole | undefined,
            hiddenNav: Array.isArray(args.hidden_nav) ? (args.hidden_nav as unknown[]).filter((h): h is string => typeof h === "string") : undefined,
          });
          return r.error ? fail(r.error) : ok(`Inbjudan är skickad till ${str(args.email)}.`);
        }
        const person = await resolvePerson(ctx, str(args.person) ?? "", { includeCustomers: true, includeInactive: true });
        if ("error" in person) return person.error;
        const r =
          args.action === "role"
            ? await setUserRole(person.found.id, (str(args.role) ?? "medarbetare") as "admin" | "medarbetare")
            : await setUserActive(person.found.id, args.active !== false);
        return r.error ? fail(r.error) : ok(`${person.found.name} är uppdaterad.`);
      });
    },
  },

  // ---------------------------------------------------------------- fakturering (admin/ekonomi)

  {
    name: "invoices",
    description:
      "Fakturering: lista underlag för en månad (list), skapa underlag för kunder (create), godkänna (approve) eller markera som skickade (sent). Månad som YYYY-MM.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "approve", "sent"] },
        month: { type: "string", description: "YYYY-MM" },
        customers: { type: "array", items: { type: "string" }, description: "Kunder (standard för approve/sent: alla den månaden)" },
      },
      required: ["action", "month"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const month = str(args.month) ?? "";
      if (!/^\d{4}-\d{2}$/.test(month)) return fail("Ange månad som YYYY-MM.");
      const ids: string[] = [];
      for (const c of Array.isArray(args.customers) ? args.customers : []) {
        if (typeof c !== "string") continue;
        const p = await resolveProject(ctx, c, { anyProject: true });
        if ("error" in p) return p.error;
        ids.push(p.found.id);
      }
      return asUser(ctx, async () => {
        if (args.action === "create") {
          if (!ids.length) return fail("Ange vilka kunder.");
          const r = await createInvoices(ids, month);
          return r.error ? fail(r.error) : ok(`${r.ids?.length ?? 0} fakturaunderlag är skapade för ${month}.`);
        }
        const db = await createUserClient();
        const start = `${month}-01`;
        let q = db.from("invoices").select("id, project_id, status, amount, period_start, period_end").gte("period_start", start).lte("period_start", addDaysISO(start, 30));
        if (ids.length) q = q.in("project_id", ids);
        const { data, error } = await q;
        if (error) return fail("Du har inte tillgång till faktureringen.");
        const rows = (data ?? []).filter((i) => String(i.period_start).startsWith(month));
        if (args.action === "list") {
          const names = await projectMap(ctx, rows.map((i) => i.project_id as string));
          return ok(`${rows.length} fakturaunderlag för ${month}.`, rows.map((i) => ({ customer: names.get(i.project_id as string)?.name, status: i.status, amount_kr: i.amount == null ? null : Number(i.amount) })));
        }
        if (!rows.length) return fail(`Inga fakturaunderlag för ${month}.`);
        const r = args.action === "approve" ? await approveInvoices(rows.map((i) => i.id)) : await markInvoicesSent(rows.map((i) => i.id));
        return r.error ? fail(r.error) : ok(`${r.count ?? rows.length} fakturor är ${args.action === "approve" ? "godkända" : "markerade som skickade"}.`);
      });
    },
  },
  ...APP_ACTION_TOOLS,
];

export function findTool(name: string) {
  return TOOLS.find((t) => t.name === name);
}
