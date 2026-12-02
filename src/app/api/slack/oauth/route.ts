import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { SLACK_BOT_SCOPES, slackOAuthConfigured } from "@/lib/intake/slack";

/**
 * "Koppla Slack" (bara admin). Första anropet skickar admin till Slack för att installera
 * appen; Slack skickar sedan tillbaka hit med en kod som byts mot appens bot-token.
 */
const STATE_COOKIE = "slack_oauth_state";

export async function GET(request: NextRequest) {
  const back = (status: string) => {
    const url = new URL("/installningar", request.url);
    url.searchParams.set("slack", status);
    const res = NextResponse.redirect(url);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/slack/oauth" });
    return res;
  };
  if (!isSupabaseConfigured || !slackOAuthConfigured()) return back("saknar-nycklar");

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", request.url));
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (profile?.role !== "admin") return back("bara-admin");

  const redirectUri = `${request.nextUrl.origin}/api/slack/oauth`;
  const code = request.nextUrl.searchParams.get("code");

  if (!code) {
    if (request.nextUrl.searchParams.get("error")) return back("avbrutet");
    const state = crypto.randomUUID();
    const params = new URLSearchParams({
      client_id: process.env.SLACK_CLIENT_ID!,
      scope: SLACK_BOT_SCOPES.join(","),
      redirect_uri: redirectUri,
      state,
    });
    const res = NextResponse.redirect(`https://slack.com/oauth/v2/authorize?${params}`);
    res.cookies.set(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/api/slack/oauth",
      maxAge: 600,
    });
    return res;
  }

  const state = request.nextUrl.searchParams.get("state");
  if (!state || state !== request.cookies.get(STATE_COOKIE)?.value) return back("fel");

  const tokenRes = await fetch("https://slack.com/api/oauth.v2.access", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.SLACK_CLIENT_ID!,
      client_secret: process.env.SLACK_CLIENT_SECRET!,
      code,
      redirect_uri: redirectUri,
    }),
    cache: "no-store",
  });
  const token = (await tokenRes.json().catch(() => null)) as {
    ok?: boolean;
    access_token?: string;
    team?: { id: string; name?: string };
    error?: string;
  } | null;
  if (!token?.ok || !token.access_token || !token.team?.id) {
    console.error("Slack: installationen misslyckades:", token?.error ?? tokenRes.status);
    return back("fel");
  }

  // Ärendena hamnar i adminens valda AI-projekt tills ett eget Slack-projekt väljs
  const { data: settings } = await supabase.from("user_settings").select("ai_project_id").maybeSingle();
  const { data: existing } = await supabase
    .from("slack_connections")
    .select("project_id")
    .eq("team_id", token.team.id)
    .maybeSingle();

  const { error } = await supabase.from("slack_connections").upsert({
    team_id: token.team.id,
    team_name: token.team.name ?? null,
    bot_token: token.access_token,
    project_id: existing?.project_id ?? settings?.ai_project_id ?? null,
    connected_by: auth.user.id,
    connected_at: new Date().toISOString(),
  });
  if (error) return back("fel");

  // Slå på Slack-intaget för den som kopplade
  await supabase.from("user_settings").upsert({ user_id: auth.user.id, ai_slack: true });
  return back("kopplad");
}
