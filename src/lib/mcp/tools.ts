import { canSeeProject, canSeeTask, visibleTasks, TASK_COLUMNS, type McpContext, type TaskRow } from "./access";
import { clockInTz, dateInTz, dayRangeUtc, todayInTz } from "@/lib/timezone";
import { getGoogleAccessToken } from "@/lib/google";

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
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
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
    parts.push("and(shared.eq.true,project_id.is.null)");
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
      title: body.trim().split("\n")[0].slice(0, 120),
      ...(opts.full ? { text: body.slice(0, 4000) } : {}),
      author: people.get(n.author_id as string) ?? "Okänd",
      project: n.project_id ? (projects.get(n.project_id as string)?.name ?? null) : null,
      shared: Boolean(n.shared),
      updated: n.updated_at,
    };
  });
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
      const [{ data: full }, { data: comments }, { data: checklist }, { data: subs }, { data: time }] = await Promise.all([
        ctx.db
          .from("tasks")
          .select("description, created_at, updated_at, completed_at, scheduled_date, start_at, end_at, epics(name), sprints!tasks_sprint_id_fkey(name, status), releases(name), support_type, sla_due_at, in_backlog, figma_url, created_by")
          .eq("id", t.id)
          .maybeSingle(),
        ctx.db.from("task_comments").select("body, created_at, author_id").eq("task_id", t.id).order("created_at", { ascending: false }).limit(20),
        ctx.db.from("task_checklist_items").select("text, done").eq("task_id", t.id).order("position"),
        ctx.db.from("tasks").select(TASK_COLUMNS).eq("parent_id", t.id).order("sort_order"),
        ctx.db.from("time_entries").select("hours").eq("task_id", t.id).eq("status", "approved"),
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
        if (patch.assignee_id) {
          patch.assigned_by = ctx.userId;
          patch.assigned_at = new Date().toISOString();
        }
        changed.push("ansvarig");
      }
      if (!changed.length) return fail("Ange vad som ska ändras.");
      const { data, error } = await ctx.db.from("tasks").update(patch).eq("id", t.id).select(TASK_COLUMNS).single();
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
      const { error } = await ctx.db.from("task_comments").insert({ task_id: res.found.id, author_id: ctx.userId, body: text });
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
          ctx.db.from("projects").select("status, work_mode, project_manager_id, billable").eq("id", p.id).maybeSingle(),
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
      "Ekonomi för en kund: timpris, budget och förbrukning per delprojekt, rapporterade timmar (debiterbara och totalt) och fakturor. Bara admin och kundens projektledare.",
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
      if (!ctx.isAdmin && proj?.project_manager_id !== ctx.userId) return fail("Bara admin och kundens projektledare ser ekonomin.");
      const today = todayFor(ctx);
      const from = str(args.from) ?? `${today.slice(0, 8)}01`;
      const to = str(args.to) ?? today;
      if (!isValidDate(from) || !isValidDate(to)) return fail("Ange datum som YYYY-MM-DD.");
      const [{ data: subs }, { data: period }, { data: allTime }, { data: invoices }] = await Promise.all([
        ctx.db.from("subprojects").select("id, name, hourly_rate, budget, active").eq("project_id", p.id).is("deleted_at", null).order("name"),
        ctx.db.from("time_entries").select("hours, billable, subproject_id").eq("project_id", p.id).eq("status", "approved").gte("date", from).lte("date", to),
        ctx.db.from("time_entries").select("hours, billable, subproject_id").eq("project_id", p.id).eq("status", "approved"),
        ctx.db.from("invoices").select("period_start, period_end, status, amount, invoice_date, fortnox_document_number").eq("project_id", p.id).order("period_end", { ascending: false }).limit(12),
      ]);
      const rate = proj?.hourly_rate == null ? null : Number(proj.hourly_rate);
      const sumH = (rows: { hours: number }[] | null | undefined, pred: (r: { hours: number; billable: boolean | null; subproject_id: string | null }) => boolean = () => true) =>
        Math.round((rows ?? []).filter((r) => pred(r as never)).reduce((n, r) => n + Number(r.hours), 0) * 100) / 100;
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
      const { data: entry } = await ctx.db.from("time_entries").select("id, project_id, hours, description, locked").eq("id", id).eq("user_id", ctx.userId).eq("status", "pending").maybeSingle();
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
      const { error } = await ctx.db
        .from("time_entries")
        .update({
          project_id: project.id,
          subproject_id: subprojectId,
          hours,
          description: str(args.note)?.slice(0, 500) ?? entry.description,
          billable: proj?.billable !== false,
          status: "approved",
        })
        .eq("id", id)
        .eq("user_id", ctx.userId);
      if (error) return fail("Tiden kunde inte godkännas.");
      return ok(`Godkänt: ${hours} h på ${project.name}.`);
    },
  },
];

export function findTool(name: string) {
  return TOOLS.find((t) => t.name === name);
}
