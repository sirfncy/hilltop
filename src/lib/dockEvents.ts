/**
 * Små signaler mellan delar av appen och den flytande verktygsraden till höger.
 * (Ingen data skickas med – mottagaren hämtar själv det senaste.)
 */
export const TIMERS_CHANGED = "hilltop:timers-changed";
export const OPEN_NOTE = "hilltop:open-note";
export const OPEN_CREATE = "hilltop:open-create";
export const OPEN_ABSENCE = "hilltop:open-absence";

/** Öppna "Skapa"-dialogen i verktygsraden (samma som knappen och tangenten C). */
export function openCreate() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_CREATE));
}

/** Öppna panelen för att ansöka om frånvaro (på Tidrapportering). */
export function openAbsence() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_ABSENCE));
}

/** Säg till verktygsraden att en klocka startats, pausats eller stoppats. */
export function notifyTimersChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(TIMERS_CHANGED));
}

/** Öppna anteckningspanelen till höger, med en viss anteckning. */
export function openNote(id: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<string>(OPEN_NOTE, { detail: id }));
}
