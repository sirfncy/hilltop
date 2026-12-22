import { READS } from "@/lib/reads";

/** Svaret, och vilken publicering som gav det: då märker en gammal flik att Hilltop har uppdaterats. */
const answer = (status: number, value?: unknown) => Response.json({ value, version: process.env.VERCEL_DEPLOYMENT_ID }, { status });

/**
 * Svarar på read() i src/lib/read.ts. Behörigheten är densamma som i resten av appen: proxyn släpper bara in
 * inloggade, och varje funktion läser med användarens egen inloggning (RLS).
 */
export async function POST(request: Request, { params }: RouteContext<"/api/read/[name]">) {
  // Bara Hilltops egna sidor: en annan webbplats kan varken skicka JSON hit eller utge sig för att vara samma adress
  const from = request.headers.get("sec-fetch-site");
  const json = request.headers.get("content-type")?.startsWith("application/json");
  if (!json || (from && from !== "same-origin")) return answer(403);

  const { name } = await params;
  if (!Object.hasOwn(READS, name)) return answer(404);
  const args: unknown = await request.json().catch(() => null);
  if (!Array.isArray(args)) return answer(400);

  const run = READS[name as keyof typeof READS] as (...args: unknown[]) => Promise<unknown>;
  return answer(200, await run(...args));
}
