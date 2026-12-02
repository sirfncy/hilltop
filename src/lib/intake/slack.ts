import { createHmac, timingSafeEqual } from "node:crypto";
import { getUserIntakeSettings, processMessage, type Service } from "./process";

/**
 * Slack: Hilltop-appen tar emot meddelanden i kanaler där den är inbjuden (Events API).
 * Kräver SLACK_SIGNING_SECRET (för att veta att anropen kommer från Slack).
 * SLACK_CLIENT_ID + SLACK_CLIENT_SECRET behövs bara för knappen "Koppla Slack".
 */

export const slackEventsConfigured = () => Boolean(process.env.SLACK_SIGNING_SECRET);
export const slackOAuthConfigured = () => Boolean(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET);

/** Rättigheter appen ber om vid installation. */
export const SLACK_BOT_SCOPES = [
  "app_mentions:read",
  "channels:history",
  "groups:history",
  "users:read",
  "users:read.email",
];

/** Kontrollerar att anropet är signerat av Slack och inte äldre än 5 minuter. */
export function verifySlackSignature(rawBody: string, timestamp: string | null, signature: string | null) {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 60 * 5) return false;
  const expected = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`).digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function slackApi<T>(token: string, method: string, params: Record<string, string>): Promise<T | null> {
  const res = await fetch(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as T & { ok?: boolean };
  return data.ok ? data : null;
}

type SlackUser = { user?: { real_name?: string; name?: string; profile?: { email?: string; real_name?: string } } };

async function userLabel(token: string, id: string) {
  const data = await slackApi<SlackUser>(token, "users.info", { user: id });
  const u = data?.user;
  if (!u) return null;
  const name = u.profile?.real_name || u.real_name || u.name || null;
  const email = u.profile?.email ?? null;
  return { name, email, text: email ? `${name ?? ""} <${email}>`.trim() : (name ?? id) };
}

/** Kontrollerar en bot-token och returnerar arbetsytan den hör till. */
export async function slackAuthTest(token: string) {
  return slackApi<{ team_id: string; team: string }>(token, "auth.test", {});
}

export type SlackMessageEvent = {
  type: string;
  subtype?: string;
  bot_id?: string;
  user?: string;
  text?: string;
  channel?: string;
  channel_type?: string;
  ts?: string;
  thread_ts?: string;
};

/** Ska händelsen hanteras alls? Bara vanliga meddelanden från människor i kanaler. */
export function isRelevantSlackEvent(e: SlackMessageEvent | undefined): e is SlackMessageEvent {
  if (!e || (e.type !== "message" && e.type !== "app_mention")) return false;
  if (e.subtype || e.bot_id || !e.user || !e.channel || !e.ts || !e.text?.trim()) return false;
  if (e.type === "message" && e.channel_type && !["channel", "group"].includes(e.channel_type)) return false;
  return true;
}

/** Hanterar ett Slack-meddelande för arbetsytan (körs efter att Slack fått sitt svar). */
export async function handleSlackEvent(svc: Service, teamId: string, event: SlackMessageEvent) {
  const { data: conn } = await svc
    .from("slack_connections")
    .select("bot_token, project_id, connected_by")
    .eq("team_id", teamId)
    .maybeSingle();
  if (!conn?.connected_by) return;

  // Admin som kopplade Slack styr av/på och är den som "skapar" ärendena
  const settings = await getUserIntakeSettings(svc, conn.connected_by);
  if (!settings.slack) return;

  const token = conn.bot_token as string;
  const externalId = `${event.channel}:${event.ts}`;

  // Byt <@U123> mot namn så att Claude kan se vem som nämns
  let text = event.text ?? "";
  const mentioned = [...new Set([...text.matchAll(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g)].map((m) => m[1]))].slice(0, 8);
  for (const id of mentioned) {
    const u = await userLabel(token, id);
    if (u) text = text.replaceAll(new RegExp(`<@${id}(\\|[^>]*)?>`, "g"), `@${u.text}`);
  }
  text = text.replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)").replace(/<(https?:[^>]+)>/g, "$1");

  const [sender, permalink, channel] = await Promise.all([
    userLabel(token, event.user!),
    slackApi<{ permalink: string }>(token, "chat.getPermalink", { channel: event.channel!, message_ts: event.ts! }),
    slackApi<{ channel: { name?: string } }>(token, "conversations.info", { channel: event.channel! }),
  ]);

  await processMessage(svc, {
    userId: conn.connected_by,
    fallbackProjectId: (conn.project_id as string | null) ?? settings.projectId,
    message: {
      source: "slack",
      externalId,
      subject: null,
      from: sender?.text ?? null,
      channel: channel?.channel?.name ?? null,
      body: text,
      link: permalink?.permalink ?? null,
    },
  });
}
