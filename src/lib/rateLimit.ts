/**
 * Enkel hastighetsbegränsning i minnet: högst `limit` anrop per `windowMs` och nyckel (t.ex. IP).
 * Gäller per serverinstans – det räcker för att stoppa gissning och översvämning, men ersätter
 * inte en brandvägg (Vercel Firewall) om trafiken skulle bli stor.
 */
const hits = new Map<string, number[]>();

export function rateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return false;
}

/** Anroparens IP från proxyns headers (Vercel sätter x-forwarded-for). */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "okand";
}
