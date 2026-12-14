import { unstable_isUnrecognizedActionError } from "next/navigation";

const KEY = "hilltop-stale-reload";

/**
 * Efter en ny publicering känner servern inte längre igen sparknapparna i en flik som var öppen
 * innan ("Failed to find Server Action"). Då laddas sidan om, så att fliken får den nya versionen.
 * Högst en gång per minut, så att ett annat fel aldrig kan ge en omladdningsloop.
 */
export function reloadIfStaleVersion(error: unknown): boolean {
  if (typeof window === "undefined" || !unstable_isUnrecognizedActionError(error)) return false;
  const last = Number(window.sessionStorage.getItem(KEY) ?? 0);
  if (Date.now() - last < 60_000) return false;
  window.sessionStorage.setItem(KEY, String(Date.now()));
  window.location.reload();
  return true;
}
