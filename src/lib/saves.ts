/** Det som är på väg att sparas just nu. safeAction lägger till, och tar bort när svaret kommit. */
const underway = new Set<Promise<unknown>>();

export const savesUnderway = () => underway.size > 0;

export function trackSave(save: Promise<unknown>) {
  underway.add(save);
  const done = () => void underway.delete(save);
  save.then(done, done);
}

/** Klar när det du hunnit spara har kommit fram – eller efter `maxMs`, om något tar lång tid. */
export async function savesDone(maxMs = 4000): Promise<void> {
  await null; // ändringar som samlas ihop i samma ögonblick (useTaskCards) ska hinna räknas med
  if (!underway.size) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.allSettled([...underway]), new Promise((done) => (timer = setTimeout(done, maxMs)))]);
  clearTimeout(timer);
}
