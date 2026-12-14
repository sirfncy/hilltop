/**
 * Små signaler mellan delar av appen och den flytande verktygsraden till höger.
 * (Ingen data skickas med – mottagaren hämtar själv det senaste.)
 */
export const TIMERS_CHANGED = "hilltop:timers-changed";
export const OPEN_NOTE = "hilltop:open-note";

/** Säg till verktygsraden att en klocka startats, pausats eller stoppats. */
export function notifyTimersChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TIMERS_CHANGED));
}

/** Öppna anteckningspanelen till höger, med en viss anteckning. */
export function openNote(id: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<string>(OPEN_NOTE, { detail: id }));
}
