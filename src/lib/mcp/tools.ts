import { canSeeProject, canSeeTask, visibleTasks, TASK_COLUMNS, type McpContext, type TaskRow } from "./access";
import { safeTz, todayInTz } from "@/lib/timezone";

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
async function todayFor(ctx: McpContext) {
  const { data } = await ctx.db.from("profiles").select("time_zone").eq("id", ctx.userId).maybeSingle();
  return todayInTz(safeTz((data as { time_zone?: string } | null)?.time_zone));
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
async function resolveProject(ctx: McpContext, input: string): Promise<Resolved<{ id: string; name: string; code: string | null }>> {
  let q = ctx.db.from("projects").select("id, name, code");
  if (!ctx.isAdmin) {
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
  return { error: fail(`Hittar inget projekt ”${input}” som du är medlem i. Använd list_projects för att se dina projekt.`) };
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
    description: "Listar projekten i Hilltop som användaren har tillgång till (id, namn och nyckel, t.ex. HIL).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(ctx) {
      let q = ctx.db.from("projects").select("id, name, code, status").neq("status", "pausat").order("name");
      if (!ctx.isAdmin) {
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
      "Rapporterar tid på ett ärende för den inloggade användaren. Ärendet anges med nyckel (HIL-12), id eller del av titeln. Tid i timmar, i kvartar (t.ex. 1.5). Datum som YYYY-MM-DD, standard är idag.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "Nyckel (HIL-12), id eller del av titeln" },
        hours: { type: "number", description: "Antal timmar, i kvartar (0.25–24)" },
        date: { type: "string", description: "Datum YYYY-MM-DD (standard: idag)" },
        note: { type: "string", description: "Kort beskrivning av vad som gjordes" },
      },
      required: ["task", "hours"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      if (ctx.isCustomer) return fail("Kunder kan inte rapportera tid.");
      const taskInput = str(args.task);
      if (!taskInput) return fail("Ange vilket ärende tiden gäller.");
      const hours = parseHours(args.hours);
      if (hours === null || hours <= 0 || hours > 24) return fail("Ange tiden som ett antal timmar mellan 0,25 och 24.");
      if (Math.abs(hours * 4 - Math.round(hours * 4)) > 1e-9) return fail("Tid rapporteras i kvartar, t.ex. 0.25, 0.5, 1.75.");
      const date = str(args.date) ?? (await todayFor(ctx));
      if (!isValidDate(date)) return fail("Datumet ska vara på formen YYYY-MM-DD.");

      const res = await resolveTask(ctx, taskInput, { anyProject: true });
      if ("error" in res) return res.error;
      const task = res.found;

      if (!task.project_id) return fail("Ärendet saknar projekt. Tid måste alltid rapporteras på ett projekt.");
      const note = str(args.note)?.slice(0, 2000) ?? null;
      // Som i appen: delprojekt (ett väljs automatiskt, flera = väntar på ditt val) och debiterbart från projektet
      const [{ data: subs }, { data: project }] = await Promise.all([
        ctx.db.from("subprojects").select("id").eq("project_id", task.project_id).eq("active", true),
        ctx.db.from("projects").select("billable").eq("id", task.project_id).maybeSingle(),
      ]);
      const subIds = (subs ?? []).map((sp) => sp.id as string);
      const needsSub = subIds.length > 1;
      const { error } = await ctx.db.from("time_entries").insert({
        user_id: ctx.userId,
        task_id: task.id,
        project_id: task.project_id,
        subproject_id: subIds.length === 1 ? subIds[0] : null,
        billable: (project as { billable?: boolean } | null)?.billable !== false,
        date,
        hours,
        description: note,
        status: needsSub ? "pending" : "approved",
      });
      if (error) return fail("Tiden kunde inte sparas.");

      const [info] = await describe(ctx, [task]);
      const { data: day } = await ctx.db.from("time_entries").select("hours").eq("user_id", ctx.userId).eq("date", date).eq("status", "approved");
      const dayTotal = (day ?? []).reduce((s, e) => s + Number(e.hours), 0);
      // Titeln visas bara om du får se ärendet – tid får rapporteras på vilket projekt som helst, men det ska inte avslöja andras ärenden
      const label = canSeeTask(ctx, task) ? `${info.key} ”${task.title}”` : info.key;
      if (needsSub) return ok(`Sparade ${hours} h på ${label} den ${date}. Projektet har flera delprojekt – välj vilket i Tidrapportering i Hilltop så godkänns tiden.`);
      return ok(`Rapporterade ${hours} h på ${label} den ${date}. Totalt den dagen: ${dayTotal} h.`);
    },
  },

  {
    name: "create_task",
    description:
      "Skapar ett nytt ärende i ett projekt. Ärendet hamnar i första kolumnen på projektets bräde. Ansvarig är som standard användaren själv.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Ärendets titel" },
        project: { type: "string", description: "Projekt: namn, nyckel (t.ex. HIL) eller id" },
        description: { type: "string", description: "Beskrivning (valfri)" },
        assignee: { type: "string", description: "Ansvarig: namn eller e-post. Standard: jag." },
        estimate_hours: { type: "number", description: "Estimat i timmar (valfritt)" },
        priority: { type: "string", enum: ["low", "medium", "high"], description: "Prioritet (standard: medium)" },
      },
      required: ["title", "project"],
      additionalProperties: false,
    },
    async run(ctx, args) {
      const title = str(args.title)?.slice(0, 300);
      if (!title) return fail("Ärendet behöver en titel.");
      const projectInput = str(args.project);
      if (!projectInput) return fail("Ange vilket projekt ärendet hör till.");

      const priority = str(args.priority) ?? "medium";
      if (!["low", "medium", "high"].includes(priority)) return fail("Prioritet ska vara low, medium eller high.");

      let estimate: number | null = null;
      if (args.estimate_hours !== undefined && args.estimate_hours !== null) {
        estimate = parseHours(args.estimate_hours);
        if (estimate === null || estimate < 0 || estimate > 9999) return fail("Estimatet ska vara ett antal timmar.");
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

      const columns = await projectColumns(ctx, project.id);
      const first = columns[0];

      const { data, error } = await ctx.db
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
          // Triggern sätter "tilldelad av" från inloggningen, som saknas här – sätt den själv
          assigned_by: ctx.userId,
          estimate_hours: estimate,
          priority,
          source: "claude",
          ai_generated: true,
        })
        .select(TASK_COLUMNS)
        .single();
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

      const { error } = await ctx.db.from("tasks").update(patch).eq("id", task.id);
      if (error) return fail("Statusen kunde inte ändras.");

      const [info] = await describe(ctx, [task]);
      const label = column?.name ?? STATUS_LABEL[status ?? ""] ?? statusInput;
      return ok(`${info.key} ”${task.title}” är nu i ${label}.`);
    },
  },

  {
    name: "my_tasks",
    description: "Visar mina öppna ärenden (tilldelade mig och inte klara).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async run(ctx) {
      const { data, error } = await ctx.db
        .from("tasks")
        .select(TASK_COLUMNS)
        .eq("assignee_id", ctx.userId)
        .eq("is_event", false)
        .neq("status", "done")
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("updated_at", { ascending: false })
        .limit(50);
      if (error) return fail("Ärendena kunde inte hämtas.");
      const rows = (data ?? []) as TaskRow[];
      if (!rows.length) return ok("Du har inga öppna ärenden.");
      return ok(`Du har ${rows.length} öppna ärenden.`, await describe(ctx, rows));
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
      const today = await todayFor(ctx);
      const from = str(args.from) ?? mondayOf(today);
      const to = str(args.to) ?? addDaysISO(mondayOf(today), 6);
      if (!isValidDate(from) || !isValidDate(to)) return fail("Datum ska vara på formen YYYY-MM-DD.");
      if (from > to) return fail("Från-datumet ligger efter till-datumet.");

      const { data, error } = await ctx.db
        .from("time_entries")
        .select("date, hours, description, status, task_id, project_id")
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
];

export function findTool(name: string) {
  return TOOLS.find((t) => t.name === name);
}
