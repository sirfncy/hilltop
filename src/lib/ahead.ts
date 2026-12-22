import { read } from "@/lib/read";
import { savesStarted } from "@/lib/saves";

/** Så länge vilar pekaren på raden innan något hämtas – inte för rader man bara far förbi. */
const REST_MS = 80;
/** Så länge gäller svaret om man dröjer med att klicka. */
const FRESH_MS = 10_000;

/**
 * Hämtar det som en rad eller ett kort öppnar redan när pekaren (eller tangentbordet) stannar på det, så att
 * innehållet oftast är klart vid klicket. Lägg `hover(id)` på raden och ta svaret med `take(id)` när den öppnas.
 * Svaret används en gång, och aldrig om du har sparat något sedan det hämtades.
 */
export function fetchAhead<T>(load: (id: string) => Promise<T>) {
  let early: { id: string; at: number; saves: number; answer: Promise<T> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fits = (id: string) => early?.id === id && early.saves === savesStarted() && Date.now() - early.at < FRESH_MS;

  const rest = (id: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (fits(id)) return;
      early = { id, at: Date.now(), saves: savesStarted(), answer: load(id) };
      early.answer.catch(() => {}); // hämtas på nytt när den öppnas
    }, REST_MS);
  };

  return {
    hover: (id: string) => ({
      onPointerEnter: () => rest(id),
      onPointerLeave: () => clearTimeout(timer),
      // Från en annan rad med tangentbordet – inte när en stängd panel lämnar tillbaka fokus till raden
      onFocus: (e: { relatedTarget: EventTarget | null }) => {
        if (e.relatedTarget) rest(id);
      },
    }),
    /** Svaret som redan är på väg, eller inget om det behöver hämtas nu. */
    take(id: string): Promise<T> | undefined {
      clearTimeout(timer);
      const answer = fits(id) ? early?.answer : undefined;
      early = undefined;
      return answer?.catch(() => load(id));
    },
  };
}

export const taskAhead = fetchAhead((id) => read("getTaskDetail", id));
export const activitiesAhead = fetchAhead((id) => read("loadActivities", id));
