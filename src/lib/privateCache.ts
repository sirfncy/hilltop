/**
 * Cachetid för sidor med privat cache ("use cache: private"): webbläsaren får visa sidan i upp till 30 sekunder
 * utan att fråga servern igen – samma som övriga sidor. Det gör att sidan kan förhämtas när man för musen över
 * menyn, så att den öppnas direkt vid klick. Egna ändringar (sparknappar) tömmer minnet direkt, så det man själv
 * ändrat syns ändå. revalidate/expire gäller bara servern, där privat cache aldrig sparas mellan besök.
 */
export const PRIVATE_PAGE = { stale: 30, revalidate: 300, expire: 3600 } as const;
