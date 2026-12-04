import type { createServiceClient } from "@/lib/supabase/service";
import { anthropicConfigured, decideIntake, type IntakeMessage, type IntakeProject } from "./claude";

/**
 * Gemensam logik för intaget: ett meddelande in → Claude bedömer → ev. nytt ärende.
 * Körs alltid med service-klienten (förbi RLS), så allt avgränsas här till rätt person och projekt.
 */

export type Service = ReturnType<typeof createServiceClient>;

export type IntakeDecisionCode = "created" | "duplicate" | "ignored" | "error" | "no_project" | "processing";

export type IncomingMessage = IntakeMessage & {
  externalId: string;
  /** Länk tillbaka till mejlet/meddelandet, läggs i ärendets beskrivning */
  link?: string | null;
};

export type ProcessResult = { decision: IntakeDecisionCode | "skipped"; taskId?: string };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function label(m: IntakeMessage) {
  const text = m.subject?.trim() || m.body.replace(/\s+/g, " ").trim();
  return clip(text || "(tomt meddelande)", 120);
}

/** Vilka meddelanden (external_id) som redan är hanterade för en källa. */
export async function alreadyProcessed(svc: Service, source: "gmail" | "slack", ids: string[]) {
  if (!ids.length) return new Set<string>();
  const { data } = await svc.from("intake_items").select("external_id").eq("source", source).in("external_id", ids);
  return new Set((data ?? []).map((r: { external_id: string }) => r.external_id));
}

/** Får personen lägga ärenden i projektet? (medlem eller admin) */
export async function canUseProject(svc: Service, userId: string, projectId: string) {
  const [{ data: member }, { data: profile }] = await Promise.all([
    svc.from("project_members").select("user_id").eq("project_id", projectId).eq("user_id", userId).maybeSingle(),
    svc.from("profiles").select("role, active").eq("id", userId).maybeSingle(),
  ]);
  if (!profile?.active) return false;
  return Boolean(member) || profile.role === "admin";
}

/** Max antal projekt och ärenden per projekt som Claude får se (håller frågan kort). */
const MAX_PROJECTS = 40;
const TASKS_PER_PROJECT = 25;

type Person = { id: string; full_name: string | null; email: string | null; active: boolean };

/** E-postadressen i "Anna Andersson <anna@kund.se>" (eller hela texten). */
const senderKey = (from: string | null) => (from?.match(/<([^>]+)>/)?.[1] ?? from ?? "").trim().toLowerCase().slice(0, 200) || null;

/**
 * Projekten personen kan lägga ärenden i, med ledtrådar till Claude: kund, personer,
 * öppna ärenden och avsändare som tidigare hamnat i projektet.
 */
async function candidateProjects(svc: Service, userId: string) {
  const { data: profile } = await svc.from("profiles").select("role, active").eq("id", userId).maybeSingle();
  if (!profile?.active) return [];
  let query = svc.from("projects").select("id, name, code, clients(name)").not("status", "in", "(avslutat,pausat)").order("name").limit(MAX_PROJECTS);
  if (profile.role !== "admin") {
    const { data: own } = await svc.from("project_members").select("project_id").eq("user_id", userId);
    const ids = (own ?? []).map((m: { project_id: string }) => m.project_id);
    if (!ids.length) return [];
    query = query.in("id", ids);
  }
  const { data: rows } = await query;
  type Row = { id: string; name: string; code: string | null; clients: { name: string } | { name: string }[] | null };
  const projects = (rows ?? []) as unknown as Row[];
  if (!projects.length) return [];
  const ids = projects.map((p) => p.id);

  const [{ data: tasks }, { data: members }, { data: senders }] = await Promise.all([
    svc
      .from("tasks")
      .select("title, project_id")
      .in("project_id", ids)
      .neq("status", "done")
      .is("parent_id", null)
      .order("created_at", { ascending: false })
      .limit(ids.length * TASKS_PER_PROJECT * 2),
    svc.from("project_members").select("project_id, profiles(id, full_name, email, active)").in("project_id", ids),
    svc
      .from("intake_items")
      .select("project_id, sender")
      .in("project_id", ids)
      .eq("decision", "created")
      .not("sender", "is", null)
      .order("processed_at", { ascending: false })
      .limit(500),
  ]);

  return projects.map((p, i) => {
    const people = ((members ?? []) as unknown as { project_id: string; profiles: Person | Person[] | null }[])
      .filter((m) => m.project_id === p.id)
      .flatMap((m) => (Array.isArray(m.profiles) ? m.profiles : m.profiles ? [m.profiles] : []))
      .filter((x) => x.active);
    const client = Array.isArray(p.clients) ? p.clients[0]?.name : p.clients?.name;
    return {
      id: p.id,
      people,
      claude: {
        ref: `P${i + 1}`,
        name: p.name,
        code: p.code,
        client: client ?? null,
        people: people.map((x) => `${x.full_name ?? "(namn saknas)"} <${x.email ?? "ingen e-post"}>`),
        openTasks: (tasks ?? [])
          .filter((t: { project_id: string }) => t.project_id === p.id)
          .slice(0, TASKS_PER_PROJECT)
          .map((t: { title: string }) => t.title),
        knownSenders: [
          ...new Set((senders ?? []).filter((x: { project_id: string }) => x.project_id === p.id).map((x: { sender: string }) => x.sender)),
        ].slice(0, 10),
      } satisfies IntakeProject,
    };
  });
}

/**
 * Hanterar ett meddelande för en person. Claude väljer själv projekt utifrån sammanhanget;
 * `fallbackProjectId` används bara när Claude inte är säker. Gör ingenting (skipped) om
 * meddelandet redan är hanterat eller om Claude inte är uppsatt. Annars sparas alltid en rad i intake_items.
 */
export async function processMessage(
  svc: Service,
  opts: { userId: string; fallbackProjectId: string | null; message: IncomingMessage },
): Promise<ProcessResult> {
  const { userId, fallbackProjectId, message } = opts;
  if (!anthropicConfigured()) return { decision: "skipped" };
  const sender = senderKey(message.from);

  // Paxa meddelandet först – unikt per källa, så samma mejl/Slack-meddelande aldrig hanteras två gånger
  const { data: claim, error: claimError } = await svc
    .from("intake_items")
    .insert({ user_id: userId, source: message.source, external_id: message.externalId, summary: label(message), decision: "processing", sender })
    .select("id")
    .single();
  if (claimError || !claim) return { decision: "skipped" };

  const finish = async (decision: IntakeDecisionCode, summary: string, taskId: string | null = null, projectId: string | null = null) => {
    await svc
      .from("intake_items")
      .update({ decision, summary: clip(summary, 500), task_id: taskId, project_id: projectId, processed_at: new Date().toISOString() })
      .eq("id", claim.id);
    return { decision, taskId: taskId ?? undefined } satisfies ProcessResult;
  };

  try {
    const candidates = await candidateProjects(svc, userId);
    if (!candidates.length) return await finish("no_project", `${label(message)} – du är inte med i något projekt`);

    const { data: recent } = await svc
      .from("intake_items")
      .select("summary")
      .eq("user_id", userId)
      .in("decision", ["created", "duplicate"])
      .order("processed_at", { ascending: false })
      .limit(30);

    const decision = await decideIntake({
      message,
      projects: candidates.map((c) => c.claude),
      recentSummaries: (recent ?? []).map((r: { summary: string | null }) => r.summary ?? "").filter(Boolean),
    });

    if (decision.duplicate_of_task_title) {
      return await finish("duplicate", `${label(message)} – finns redan: ${decision.duplicate_of_task_title}`);
    }
    if (!decision.create || !decision.title) {
      return await finish("ignored", `${label(message)} – ${decision.reason || "inget arbete att göra"}`);
    }

    // Claudes val, annars reservprojektet (om personen får använda det)
    const chosen =
      candidates.find((c) => c.claude.ref === decision.project_ref) ?? candidates.find((c) => c.id === fallbackProjectId) ?? null;
    if (!chosen) {
      return await finish("no_project", `${label(message)} – Claude hittade inget passande projekt`);
    }
    const projectId = chosen.id;
    const people = chosen.people;

    const assignee = decision.assignee_email
      ? (people.find((p) => p.email?.toLowerCase() === decision.assignee_email) ?? null)
      : null;

    // Första kolumnen på projektets bräde
    const { data: column } = await svc
      .from("board_columns")
      .select("id, task_status, boards!inner(project_id, created_at)")
      .eq("boards.project_id", projectId)
      .order("position", { ascending: true })
      .limit(1)
      .maybeSingle();

    let sortOrder = 0;
    if (column) {
      const { data: top } = await svc
        .from("tasks")
        .select("sort_order")
        .eq("board_column_id", column.id)
        .order("sort_order", { ascending: true })
        .limit(1)
        .maybeSingle();
      sortOrder = top ? Number(top.sort_order) - 1 : 0;
    }

    const origin = message.source === "gmail" ? "mejl" : "Slack";
    const description = [
      decision.description,
      "",
      `Skapat av Claude från ${origin}${message.from ? ` från ${message.from}` : ""}${message.subject ? `: ”${message.subject}”` : ""}.`,
      message.link ? message.link : null,
    ]
      .filter((l) => l !== null)
      .join("\n");

    const { data: task, error } = await svc
      .from("tasks")
      .insert({
        title: decision.title,
        description,
        project_id: projectId,
        board_column_id: column?.id ?? null,
        status: column?.task_status ?? "todo",
        sort_order: sortOrder,
        source: message.source,
        ai_generated: true,
        external_id: message.externalId,
        created_by: userId,
        assignee_id: assignee?.id ?? null,
      })
      .select("id")
      .single();
    if (error || !task) throw new Error(`Ärendet kunde inte sparas (${error?.code ?? "okänt"})`);

    await svc.rpc("push_notification", {
      p_user: userId,
      p_type: "ai_task",
      p_title: "Claude skapade ett ärende",
      p_body: decision.title,
      p_task: task.id,
      p_project: projectId,
      p_dedupe: `ai_task:${task.id}`,
    });

    return await finish("created", decision.title, task.id, projectId);
  } catch (e) {
    console.error(`Intag (${message.source}):`, e instanceof Error ? e.message : "okänt fel");
    return await finish("error", `${label(message)} – kunde inte bedömas`);
  }
}

/** Projektet där personens AI-ärenden hamnar (eller null). */
export async function getUserIntakeSettings(svc: Service, userId: string) {
  const { data } = await svc
    .from("user_settings")
    .select("ai_gmail, ai_slack, ai_project_id")
    .eq("user_id", userId)
    .maybeSingle();
  return {
    gmail: Boolean(data?.ai_gmail),
    slack: Boolean(data?.ai_slack),
    projectId: (data?.ai_project_id as string | null) ?? null,
  };
}
