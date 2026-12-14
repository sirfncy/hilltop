import { timingSafeEqual } from "node:crypto";
import { sendPendingNotificationEmails } from "@/lib/email/notifications";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";

async function remindOverdueSupport(): Promise<number> {
  if (!serviceConfigured) return 0;
  const { data, error } = await createServiceClient().rpc("support_sla_sweep");
  if (error) console.error("support_sla_sweep:", error.message);
  return (data as number | null) ?? 0;
}

/** Skyddsnät: skickar mejl som inte gått iväg direkt. Anropas av cron med `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return new Response("Unauthorized", { status: 401 });
  }
  // Supportärenden som passerat måltiden: notis (och mejl) till den som har ärendet, en gång per ärende
  const overdue = await remindOverdueSupport();
  return Response.json({ overdue, sent: await sendPendingNotificationEmails() });
}
