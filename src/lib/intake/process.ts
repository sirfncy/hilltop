import type { createServiceClient } from "@/lib/supabase/service";
import { anthropicConfigured, decideIntake, type IntakeMessage } from "./claude";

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

/**
 * Hanterar ett meddelande för en person. Gör ingenting (skipped) om det redan är hanterat
 * eller om Claude inte är uppsatt. Annars sparas alltid en rad i intake_items.
 */
export async function processMessage(
  svc: Service,
  opts: { userId: string; projectId: string | null; message: IncomingMessage },
): Promise<ProcessResult> {
  const { userId, projectId, message } = opts;
  if (!anthropicConfigured()) return { decision: "skipped" };

  // Paxa meddelandet först – unikt per källa, så samma mejl/Slack-meddelande aldrig hanteras två gånger
  const { data: claim, error: claimError } = await svc
    .from("intake_items")
    .insert({ user_id: userId, source: message.source, external_id: message.externalId, summary: label(message), decision: "processing" })
    .select("id")
    .single();
  if (claimError || !claim) return { decision: "skipped" };

  const finish = async (decision: IntakeDecisionCode, summary: string, taskId: string | null = null) => {
    await svc
      .from("intake_items")
      .update({ decision, summary: clip(summary, 500), task_id: taskId, processed_at: new Date().toISOString() })
      .eq("id", claim.id);
    return { decision, taskId: taskId ?? undefined } satisfies ProcessResult;
  };

  try {
    if (!projectId || !(await canUseProject(svc, userId, projectId))) {
      return await finish("no_project", `${label(message)} – inget projekt valt för Claudes ärenden`);
    }

    const [{ data: tasks }, { data: recent }, { data: members }] = await Promise.all([
      svc
        .from("tasks")
        .select("title")
        .eq("project_id", projectId)
        .neq("status", "done")
        .order("created_at", { ascending: false })
        .limit(200),
      svc
        .from("intake_items")
        .select("summary")
        .eq("user_id", userId)
        .in("decision", ["created", "duplicate"])
        .order("processed_at", { ascending: false })
        .limit(30),
      svc.from("project_members").select("profiles(id, full_name, email, active)").eq("project_id", projectId),
    ]);

    type Person = { id: string; full_name: string | null; email: string | null; active: boolean };
    const people = ((members ?? []) as unknown as { profiles: Person | Person[] | null }[])
      .flatMap((m) => (Array.isArray(m.profiles) ? m.profiles : m.profiles ? [m.profiles] : []))
      .filter((p) => p.active);

    const decision = await decideIntake({
      message,
      openTaskTitles: (tasks ?? []).map((t: { title: string }) => t.title),
      recentSummaries: (recent ?? []).map((r: { summary: string | null }) => r.summary ?? "").filter(Boolean),
      people: people.map((p) => ({ name: p.full_name, email: p.email })),
    });

    if (decision.duplicate_of_task_title) {
      return await finish("duplicate", `${label(message)} – finns redan: ${decision.duplicate_of_task_title}`);
    }
    if (!decision.create || !decision.title) {
      return await finish("ignored", `${label(message)} – ${decision.reason || "inget arbete att göra"}`);
    }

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

    return await finish("created", decision.title, task.id);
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
