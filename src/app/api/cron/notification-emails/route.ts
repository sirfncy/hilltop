import { sendPendingNotificationEmails } from "@/lib/email/notifications";

/** Skyddsnät: skickar mejl som inte gått iväg direkt. Anropas av cron med `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json({ sent: await sendPendingNotificationEmails() });
}
