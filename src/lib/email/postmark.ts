import { fetchWithTimeout } from "@/lib/safeFetch";

/**
 * Postmark – mejlutskick. Utan POSTMARK_SERVER_TOKEN och POSTMARK_FROM skickas inget
 * (appen fungerar som vanligt, bara utan mejl).
 */
export const postmarkConfigured = Boolean(process.env.POSTMARK_SERVER_TOKEN && process.env.POSTMARK_FROM);

export type Mail = { to: string; subject: string; html: string; text: string };

/** Skickar ett mejl. Returnerar true om Postmark tog emot det. */
export async function sendMail(mail: Mail): Promise<boolean> {
  if (!postmarkConfigured) return false;
  try {
    const res = await fetchWithTimeout("https://api.postmarkapp.com/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Postmark-Server-Token": process.env.POSTMARK_SERVER_TOKEN!,
      },
      body: JSON.stringify({
        From: process.env.POSTMARK_FROM,
        To: mail.to,
        Subject: mail.subject,
        HtmlBody: mail.html,
        TextBody: mail.text,
        MessageStream: process.env.POSTMARK_MESSAGE_STREAM || "outbound",
      }),
    });
    if (!res.ok) console.error("Postmark:", res.status, (await res.text()).slice(0, 200));
    return res.ok;
  } catch (e) {
    console.error("Postmark:", e instanceof Error ? e.message : "okänt fel");
    return false;
  }
}
