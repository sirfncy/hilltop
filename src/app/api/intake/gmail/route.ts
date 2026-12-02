import { timingSafeEqual } from "node:crypto";
import { getGoogleAccessToken, googleConfigured } from "@/lib/google";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { anthropicConfigured } from "@/lib/intake/claude";
import { runGmailIntake } from "@/lib/intake/gmail";

/**
 * Körs av ett schema (cron), t.ex. var 15:e minut: läser mejl för alla som slagit på
 * "Låt Claude läsa min Gmail" och skapar ärenden. Skyddas med CRON_SECRET:
 *   Authorization: Bearer <CRON_SECRET>
 */
export const maxDuration = 300;

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  if (!secret) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(request: Request) {
  if (!process.env.CRON_SECRET || !serviceConfigured || !googleConfigured || !anthropicConfigured()) {
    return Response.json({ error: "Inte uppsatt" }, { status: 503 });
  }
  if (!authorized(request)) return Response.json({ error: "Obehörig" }, { status: 401 });

  const svc = createServiceClient();
  const { data: users } = await svc.from("user_settings").select("user_id, ai_project_id").eq("ai_gmail", true);

  const summary = { users: 0, created: 0, skipped: 0, errors: 0, missingScope: 0 };
  for (const u of users ?? []) {
    summary.users++;
    // getGoogleAccessToken är skriven för SSR-klienten men gör bara vanliga frågor
    const token = await getGoogleAccessToken(svc as unknown as Parameters<typeof getGoogleAccessToken>[0], u.user_id);
    if (!token) {
      summary.errors++;
      continue;
    }
    const r = await runGmailIntake(svc, { userId: u.user_id, projectId: u.ai_project_id, accessToken: token });
    summary.created += r.created;
    summary.skipped += r.skipped;
    summary.errors += r.errors;
    if (r.error === "missing_scope") summary.missingScope++;
    else if (r.error) summary.errors++;
  }
  return Response.json(summary);
}

export const GET = run;
export const POST = run;
