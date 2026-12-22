import type { McpContext, TaskRow } from "./access";

/**
 * Det en kund inte får göra via Claude-kopplingen. Samma regler finns i databasen (guard_customer_task, tasks_delete
 * och notes_insert/notes_update), men här får kunden ett begripligt svar och regeln gäller även om en skrivning
 * skulle gå med service-klienten.
 */
export const CUSTOMER_PLANNING = "Kunder kan inte ändra ärendets planering (kund, sprint, backlog eller release). Skriv en kommentar på ärendet om något behöver flyttas.";
export const CUSTOMER_SUPPORT_DELETE = "Supportärenden kan inte tas bort. Skriv en kommentar om ärendet inte längre är aktuellt.";
export const CUSTOMER_NOTE_SHARE = "Välj en kund för anteckningen för att kunna dela den.";
export const CUSTOMER_ASSIGNEE = "Personen är inte med i projektet.";

/** Får personen tilldelas i projektet? Personalen får välja vem som helst, kunder bara projektets medlemmar. */
export async function mayAssign(ctx: McpContext, projectId: string | null, personId: string | null | undefined): Promise<boolean> {
  if (!ctx.isCustomer || !personId) return true;
  if (!projectId) return false;
  const { data } = await ctx.db.from("project_members").select("user_id").eq("project_id", projectId).eq("user_id", personId).maybeSingle();
  return Boolean(data);
}

/** Hör anteckningen till en kund (annars får en kund inte dela den)? */
export async function noteHasProject(ctx: McpContext, noteId: string): Promise<boolean> {
  const { data } = await ctx.db.from("notes").select("project_id").eq("id", noteId).maybeSingle();
  return Boolean(data?.project_id);
}

const PLANNING_ACTIONS = new Set(["setTaskSprint", "setTaskBacklog", "setTaskRelease", "saveSprintPrep"]);

/** Spärrarna för run_action. Svarar med felet, eller null om det går bra. */
export async function customerActionError(ctx: McpContext, action: string, params: unknown[]): Promise<string | null> {
  if (!ctx.isCustomer) return null;
  if (PLANNING_ACTIONS.has(action)) return CUSTOMER_PLANNING;
  const id = (v: unknown) => (typeof v === "string" ? v : "");
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const task = async (taskId: string) =>
    (await ctx.db.from("tasks").select("project_id, is_support").eq("id", taskId).maybeSingle()).data as Pick<TaskRow, "project_id" | "is_support"> | null;

  switch (action) {
    case "createRelease": {
      const ids = obj(params[1]).taskIds;
      return Array.isArray(ids) && ids.length ? CUSTOMER_PLANNING : null;
    }
    case "deleteTask":
      return (await task(id(params[0])))?.is_support ? CUSTOMER_SUPPORT_DELETE : null;
    case "createNote": {
      const input = obj(params[0]);
      return input.shared && !input.projectId ? CUSTOMER_NOTE_SHARE : null;
    }
    case "setNoteShared":
      return params[1] && !(await noteHasProject(ctx, id(params[0]))) ? CUSTOMER_NOTE_SHARE : null;
    case "updateTask":
    case "createSubtask": {
      const person = id(obj(params[1]).assignee_id);
      return person && !(await mayAssign(ctx, (await task(id(params[0])))?.project_id ?? null, person)) ? CUSTOMER_ASSIGNEE : null;
    }
    case "createProjectTask":
      return (await mayAssign(ctx, id(params[0]), id(obj(params[1]).assignee_id))) ? null : CUSTOMER_ASSIGNEE;
    case "createCard": {
      const person = id(obj(params[2]).assignee_id);
      if (!person) return null;
      const { data } = await ctx.db.from("board_columns").select("boards(project_id)").eq("id", id(params[0])).maybeSingle();
      const projectId = (data?.boards as unknown as { project_id: string | null } | null)?.project_id ?? null;
      return (await mayAssign(ctx, projectId, person)) ? null : CUSTOMER_ASSIGNEE;
    }
    case "createTaskFromMail": {
      const input = obj(params[0]);
      return (await mayAssign(ctx, id(input.projectId) || null, id(input.assigneeId))) ? null : CUSTOMER_ASSIGNEE;
    }
    default:
      return null;
  }
}
