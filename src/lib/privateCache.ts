import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Cachetid för sidor med privat cache ("use cache: private"): webbläsaren får visa sidan i upp till 30 sekunder
 * utan att fråga servern igen – samma som övriga sidor. Det gör att sidan kan förhämtas när man för musen över
 * menyn, så att den öppnas direkt vid klick. Egna ändringar (sparknappar) tömmer minnet direkt, så det man själv
 * ändrat syns ändå. revalidate/expire gäller bara servern, där privat cache aldrig sparas mellan besök.
 */
export const PRIVATE_PAGE = { stale: 30, revalidate: 300, expire: 3600 } as const;

const scope = new AsyncLocalStorage<true>();

/**
 * Kör sidans innehåll som privat cache. Inuti får connection() inte anropas, så Supabase-klienten hoppar
 * över den här (kakorna läses ändå per besök). Överallt annars behövs den, så att förhämtningar av sidans
 * ram inte försöker fråga databasen.
 */
export function inPrivateScope<T>(fn: () => Promise<T>): Promise<T> {
  return scope.run(true, fn);
}

/** Körs koden just nu inuti en sida med privat cache? */
export function isInPrivateScope(): boolean {
  return scope.getStore() === true;
}
