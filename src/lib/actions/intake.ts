"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { slackAuthTest } from "@/lib/intake/slack";

type Result = { error?: string };
const DEMO = "Demoläge – inget sparas.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

async function requireAdmin() {
  const ctx = await requireUser();
  const { data } = await ctx.supabase.from("profiles").select("role").eq("id", ctx.user.id).maybeSingle();
  return data?.role === "admin" ? ctx : null;
}

/** Projektet måste finnas och synas för dig (RLS: medlem eller admin). */
async function visibleProject(supabase: Awaited<ReturnType<typeof createClient>>, projectId: string | null) {
  if (projectId === null) return true;
  if (!UUID.test(projectId)) return false;
  const { data } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
  return Boolean(data);
}

/** Sparar Slack av/på (admin). */
export async function saveAiIntake(input: { slack?: boolean }): Promise<Result> {
  if (!isSupabaseConfigured) return { error: DEMO };
  const { supabase, user } = await requireUser();

  const row: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() };
  if (typeof input.slack === "boolean") row.ai_slack = input.slack;

  const { error } = await supabase.from("user_settings").upsert(row);
  if (error) return { error: "Inställningen kunde inte sparas." };
  revalidatePath("/installningar");
  return {};
}

/** Admin: koppla Slack genom att klistra in appens bot-token (xoxb-…). */
export async function saveSlackBotToken(token: string): Promise<Result> {
  if (!isSupabaseConfigured) return { error: DEMO };
  const value = token.trim();
  if (!/^xoxb-[A-Za-z0-9-]+$/.test(value)) return { error: "Token ska börja med xoxb-." };
  const ctx = await requireAdmin();
  if (!ctx) return { error: "Bara admin kan koppla Slack." };

  const info = await slackAuthTest(value);
  if (!info) return { error: "Slack godkände inte token. Kontrollera att appen är installerad." };

  const { data: settings } = await ctx.supabase.from("user_settings").select("ai_project_id").eq("user_id", ctx.user.id).maybeSingle();
  const { error } = await ctx.supabase.from("slack_connections").upsert({
    team_id: info.team_id,
    team_name: info.team,
    bot_token: value,
    project_id: settings?.ai_project_id ?? null,
    connected_by: ctx.user.id,
    connected_at: new Date().toISOString(),
  });
  if (error) return { error: "Kopplingen kunde inte sparas." };
  await ctx.supabase.from("user_settings").upsert({ user_id: ctx.user.id, ai_slack: true });
  revalidatePath("/installningar");
  return {};
}

/** Admin: vilket projekt Slack-ärenden hamnar i (tomt = samma som ditt eget val). */
export async function setSlackProject(projectId: string | null): Promise<Result> {
  if (!isSupabaseConfigured) return { error: DEMO };
  const ctx = await requireAdmin();
  if (!ctx) return { error: "Bara admin kan ändra Slack." };
  if (!(await visibleProject(ctx.supabase, projectId || null))) return { error: "Projektet finns inte." };
  const { data, error } = await ctx.supabase
    .from("slack_connections")
    .update({ project_id: projectId || null })
    .neq("team_id", "")
    .select("team_id");
  if (error || !data?.length) return { error: "Slack är inte kopplat." };
  revalidatePath("/installningar");
  return {};
}

/** Admin: koppla bort Slack (token raderas). */
export async function disconnectSlack(): Promise<Result> {
  if (!isSupabaseConfigured) return { error: DEMO };
  const ctx = await requireAdmin();
  if (!ctx) return { error: "Bara admin kan ändra Slack." };
  const { error } = await ctx.supabase.from("slack_connections").delete().neq("team_id", "");
  if (error) return { error: "Kopplingen kunde inte tas bort." };
  revalidatePath("/installningar");
  return {};
}
