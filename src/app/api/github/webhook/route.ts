import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { githubConfig, handleGithubEvent, validSignature } from "@/lib/github";

/**
 * Tar emot GitHubs webhook (push och pull request). Läggs in under Settings → Webhooks i den
 * GitHub-organisation eller det repo där koden ligger. Hemligheten är GITHUB_WEBHOOK_SECRET.
 */
export async function POST(request: Request) {
  const conn = githubConfig();
  if (!conn || !serviceConfigured) return new Response("Ingen GitHub-koppling", { status: 404 });

  const body = await request.text();
  if (!validSignature(body, request.headers.get("x-hub-signature-256"), conn.webhook_secret)) {
    return new Response("Fel signatur", { status: 401 });
  }
  const event = request.headers.get("x-github-event") ?? "";
  if (event === "ping") return Response.json({ ok: true });
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new Response("Kunde inte läsa innehållet (välj application/json)", { status: 400 });
  }
  const tasks = await handleGithubEvent(createServiceClient(), conn, event, payload);
  return Response.json({ ok: true, tasks });
}
