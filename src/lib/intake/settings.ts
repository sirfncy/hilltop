import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { serviceConfigured } from "@/lib/supabase/service";
import { getCurrentProfile } from "@/lib/auth";
import { googleConfigured } from "@/lib/google";
import type { FilterOption } from "@/components/FilterMenu";
import { anthropicConfigured } from "./claude";
import { slackEventsConfigured, slackOAuthConfigured } from "./slack";

export type IntakeRecentItem = {
  id: string;
  source: "gmail" | "slack";
  summary: string | null;
  decision: string | null;
  processedAt: string;
  taskKey: string | null;
  taskId: string | null;
};

export type AiIntakeSettingsProps = {
  demo: boolean;
  isAdmin: boolean;
  /** Det som saknas i .env.local / uppsättningen */
  missing: { anthropic: boolean; service: boolean; google: boolean; cron: boolean };
  projects: FilterOption[];
  /** null för den som inte är admin */
  slack: {
    enabled: boolean;
    eventsReady: boolean;
    oauthReady: boolean;
    connection: { teamName: string | null; projectId: string | null; connectedByMe: boolean } | null;
  } | null;
  recent: IntakeRecentItem[];
};

const DEMO: AiIntakeSettingsProps = {
  demo: true,
  isAdmin: true,
  missing: { anthropic: true, service: true, google: true, cron: true },
  projects: [],
  slack: { enabled: false, eventsReady: false, oauthReady: false, connection: null },
  recent: [],
};

/** Allt som inställningen "Claude skapar ärenden" behöver. Anropa under <Suspense>. */
export async function getAiIntakeSettings(): Promise<AiIntakeSettingsProps> {
  if (!isSupabaseConfigured) return DEMO;
  const supabase = await createClient();
  const profile = await getCurrentProfile();
  if (!profile) return DEMO;
  const isAdmin = profile.role === "admin";

  const [{ data: settings }, { data: projects }, { data: recent }, slackRow] = await Promise.all([
    supabase.from("user_settings").select("ai_slack").eq("user_id", profile.id).maybeSingle(),
    supabase.from("projects").select("id, name, code, status").not("status", "in", "(avslutat,pausat)").order("name"),
    supabase
      .from("intake_items")
      .select("id, source, summary, decision, processed_at, task_id, task:tasks(number, project:projects(code))")
      .eq("user_id", profile.id)
      .eq("source", "slack")
      .order("processed_at", { ascending: false })
      .limit(10),
    isAdmin
      ? supabase.from("slack_connections").select("team_name, project_id, connected_by").limit(1).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  type Row = {
    id: string;
    source: "gmail" | "slack";
    summary: string | null;
    decision: string | null;
    processed_at: string;
    task_id: string | null;
    task: { number: number | null; project: { code: string | null } | { code: string | null }[] | null } | null;
  };
  const one = <T,>(v: T | T[] | null | undefined) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

  const slack = slackRow.data as { team_name: string | null; project_id: string | null; connected_by: string | null } | null;

  return {
    demo: false,
    isAdmin,
    missing: {
      anthropic: !anthropicConfigured(),
      service: !serviceConfigured,
      google: !googleConfigured,
      cron: !process.env.CRON_SECRET,
    },
    projects: (projects ?? []).map((p: { id: string; name: string; code: string | null }) => ({
      value: p.id,
      label: p.name,
      hint: p.code,
    })),
    slack: isAdmin
      ? {
          enabled: Boolean(settings?.ai_slack),
          eventsReady: slackEventsConfigured(),
          oauthReady: slackOAuthConfigured(),
          connection: slack
            ? { teamName: slack.team_name, projectId: slack.project_id, connectedByMe: slack.connected_by === profile.id }
            : null,
        }
      : null,
    recent: ((recent ?? []) as unknown as Row[]).map((r) => {
      const task = one(r.task);
      const code = one(task?.project)?.code ?? null;
      return {
        id: r.id,
        source: r.source,
        summary: r.summary,
        decision: r.decision,
        processedAt: r.processed_at,
        taskId: r.task_id,
        taskKey: task?.number && code ? `${code}-${task.number}` : null,
      };
    }),
  };
}
