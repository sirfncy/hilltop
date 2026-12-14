import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Bilden överst i varje mejlkort: en ljusblå platta med en ikon som visar vad mejlet handlar
 * om. Bilderna ligger i public/email/ och bäddas in som base64 (data-URI) i mejlet, så de
 * alltid visas – även innan de är deployade och utan att mejlklienten behöver hämta något.
 */
export type EmailIcon =
  | "welcome"
  | "assigned"
  | "comment"
  | "mention"
  | "deadline"
  | "time-approval"
  | "absence-request"
  | "absence-decided"
  | "absence-cancelled"
  | "support-new"
  | "support-received"
  | "support-started"
  | "support-resolved"
  | "support-sla";

const cache = new Map<EmailIcon, string>();

function dataUri(icon: EmailIcon): string {
  let uri = cache.get(icon);
  if (!uri) {
    const buf = readFileSync(join(process.cwd(), "public", "email", `${icon}.png`));
    uri = `data:image/png;base64,${buf.toString("base64")}`;
    cache.set(icon, uri);
  }
  return uri;
}

export function emailBadge(icon: EmailIcon): string {
  return `<img src="${dataUri(icon)}" width="464" height="196" alt="" style="display:block;width:100%;max-width:464px;height:auto;border-radius:16px;margin:0 0 20px" />`;
}
