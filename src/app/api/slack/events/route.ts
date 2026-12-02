import { after } from "next/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { anthropicConfigured } from "@/lib/intake/claude";
import {
  handleSlackEvent,
  isRelevantSlackEvent,
  slackEventsConfigured,
  verifySlackSignature,
  type SlackMessageEvent,
} from "@/lib/intake/slack";

/**
 * Slack Events API: Slack skickar hit nya meddelanden i kanaler där Hilltop-appen finns.
 * Svarar direkt (Slack vill ha svar inom 3 s) och låter Claude bedöma meddelandet efteråt.
 */
export const maxDuration = 60;

type Payload = {
  type?: string;
  challenge?: string;
  team_id?: string;
  event?: SlackMessageEvent;
};

export async function POST(request: Request) {
  if (!slackEventsConfigured()) return Response.json({ error: "Inte uppsatt" }, { status: 503 });

  const raw = await request.text();
  const ok = verifySlackSignature(
    raw,
    request.headers.get("x-slack-request-timestamp"),
    request.headers.get("x-slack-signature"),
  );
  if (!ok) return Response.json({ error: "Ogiltig signatur" }, { status: 401 });

  let payload: Payload;
  try {
    payload = JSON.parse(raw) as Payload;
  } catch {
    return Response.json({ error: "Ogiltig JSON" }, { status: 400 });
  }

  if (payload.type === "url_verification") {
    return Response.json({ challenge: payload.challenge ?? "" });
  }

  const event = payload.event;
  if (
    payload.type === "event_callback" &&
    payload.team_id &&
    isRelevantSlackEvent(event) &&
    serviceConfigured &&
    anthropicConfigured()
  ) {
    const teamId = payload.team_id;
    after(async () => {
      try {
        await handleSlackEvent(createServiceClient(), teamId, event);
      } catch (e) {
        console.error("Slack-intag:", e instanceof Error ? e.message : "okänt fel");
      }
    });
  }

  return new Response(null, { status: 200 });
}
