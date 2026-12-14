import { headers } from "next/headers";

/**
 * Appens adress för länkar i mejl (återställ lösenord, inbjudan).
 * Tar APP_URL i första hand: adressen i förfrågan (Host) kan förfalskas, och då skulle
 * en äkta återställningslänk peka till någon annans sajt.
 */
export async function appOriginForLinks(): Promise<string> {
  const fixed = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  if (fixed) return fixed;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}

/** Anroparens IP i en server action (Vercel sätter x-forwarded-for). */
export async function actionIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "okand";
}
