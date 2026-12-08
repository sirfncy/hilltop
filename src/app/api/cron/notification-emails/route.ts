import { timingSafeEqual } from "node:crypto";
import { sendPendingNotificationEmails } from "@/lib/email/notifications";

/** Skyddsnät: skickar mejl som inte gått iväg direkt. Anropas av cron med `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json({ sent: await sendPendingNotificationEmails() });
}
