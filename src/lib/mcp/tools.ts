import { canSeeProject, canSeeTask, visibleTasks, TASK_COLUMNS, type McpContext, type TaskRow } from "./access";
import { dayRangeUtc, todayInTz } from "@/lib/timezone";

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

type QuickTask = { id: string; title: string; done: boolean; description: string | null; estimate_hours: number | null };

/**
 * Mina snabbuppgifter (Mitt arbete): öppna och de som bockats av i dag. Klara från tidigare dagar
 * rensas vid midnatt, precis som i appen.
 */
async function quickTasks(ctx: McpContext): Promise<QuickTask[]> {
  const startOfToday = dayRangeUtc(todayFor(ctx), ctx.timeZone).from;
  await ctx.db.from("inbox_todos").delete().eq("user_id", ctx.userId).eq("done", true).lt("done_at", startOfToday);
  const { data, error } = await ctx.db
    .from("inbox_todos")
    .select("id, title, done, description, estimate_hours")
    .eq("user_id", ctx.userId)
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
  if (!ctx.isAdmin && !opts.anyProject) {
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
        const { data, error } = await ctx.db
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
          .single();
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
          due_date: due,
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
