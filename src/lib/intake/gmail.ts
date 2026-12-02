import { alreadyProcessed, processMessage, type IncomingMessage, type Service } from "./process";

/** Läser mejl (bara läsning) och lämnar dem till intaget. */

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export type GmailRunResult = { created: number; skipped: number; errors: number; error?: "missing_scope" | "gmail_error" };

type Part = {
  mimeType?: string;
  body?: { data?: string };
  parts?: Part[];
  headers?: { name: string; value: string }[];
};

const decode = (data?: string) => (data ? Buffer.from(data, "base64url").toString("utf8") : "");

function findPart(part: Part | undefined, mime: string): string {
  if (!part) return "";
  if (part.mimeType === mime && part.body?.data) return decode(part.body.data);
  for (const p of part.parts ?? []) {
    const hit = findPart(p, mime);
    if (hit) return hit;
  }
  return "";
}

function htmlToText(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n");
}

/** Tar bort citerade tidigare mejl ("> …" och "Den … skrev:") så att bara det nya skickas till Claude. */
function stripQuoted(text: string) {
  const cut = text.search(/\n(On .+wrote:|Den .+skrev:|-----Original Message-----|Från: .+\n)/);
  const body = cut > 0 ? text.slice(0, cut) : text;
  return body
    .split("\n")
    .filter((l) => !l.startsWith(">"))
    .join("\n")
    .trim();
}

async function gmailGet<T>(token: string, path: string): Promise<{ ok: true; data: T } | { ok: false; status: number }> {
  const res = await fetch(`${GMAIL}${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, data: (await res.json()) as T };
}

/** Mejl i inkorgen från senaste dygnet (max 20), utom egna. */
export async function runGmailIntake(
  svc: Service,
  opts: { userId: string; projectId: string | null; accessToken: string },
): Promise<GmailRunResult> {
  const result: GmailRunResult = { created: 0, skipped: 0, errors: 0 };
  const q = new URLSearchParams({ q: "newer_than:1d -from:me", labelIds: "INBOX", maxResults: "20" });
  const list = await gmailGet<{ messages?: { id: string }[] }>(opts.accessToken, `/messages?${q}`);
  if (!list.ok) {
    // 403 = kopplingen saknar Gmail-behörighet (personen behöver koppla om Google)
    return { ...result, error: list.status === 403 ? "missing_scope" : "gmail_error" };
  }

  const ids = (list.data.messages ?? []).map((m) => m.id);
  const done = await alreadyProcessed(svc, "gmail", ids);

  for (const id of ids) {
    if (done.has(id)) {
      result.skipped++;
      continue;
    }
    const msg = await gmailGet<{ id: string; snippet?: string; labelIds?: string[]; payload?: Part }>(
      opts.accessToken,
      `/messages/${encodeURIComponent(id)}?format=full`,
    );
    if (!msg.ok) {
      result.errors++;
      continue;
    }
    const headers = msg.data.payload?.headers ?? [];
    const header = (name: string) => headers.find((h) => h.name.toLowerCase() === name)?.value ?? null;

    const plain = findPart(msg.data.payload, "text/plain");
    const body = stripQuoted(plain || htmlToText(findPart(msg.data.payload, "text/html")) || msg.data.snippet || "");

    const message: IncomingMessage = {
      source: "gmail",
      externalId: id,
      subject: header("subject"),
      from: header("from"),
      body,
      link: `https://mail.google.com/mail/u/0/#all/${id}`,
    };

    const r = await processMessage(svc, { userId: opts.userId, fallbackProjectId: opts.projectId, message });
    if (r.decision === "created") result.created++;
    else if (r.decision === "error") result.errors++;
    else result.skipped++;
  }
  return result;
}
