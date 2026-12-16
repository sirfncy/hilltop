import { loadActivities } from "@/lib/actions/prospects";

type Loaded = Awaited<ReturnType<typeof loadActivities>>;

/** Hur länge en förhämtad logg får användas innan den hämtas igen */
const FRESH_MS = 30_000;
const cache = new Map<string, { at: number; promise: Promise<Loaded> }>();

/**
 * Prospektets aktivitetslogg. Börjar hämtas redan när musen är över kortet, så att panelen
 * har loggen direkt när den öppnas.
 */
export function activitiesFor(id: string): Promise<Loaded> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.promise;
  const promise = loadActivities(id).catch(() => ({ activities: null }));
  cache.set(id, { at: Date.now(), promise });
  promise.then((res) => !res.activities && cache.delete(id));
  return promise;
}

/** Glöm loggen (efter en ändring), så att nästa öppning hämtar den på nytt */
export function forgetActivities(id: string) {
  cache.delete(id);
}
