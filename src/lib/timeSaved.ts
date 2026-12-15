/** Namnet på händelsen som skickas i webbläsaren när du har sparat tid. */
export const TIME_SAVED_EVENT = "hilltop:time-saved";

/**
 * Säg till resten av appen att tid har sparats (t.ex. så att konfettin kan visas när veckans mål nås).
 * `date` (YYYY-MM-DD) är dagen tiden sparades på; utan värde gäller det idag.
 */
export function notifyTimeSaved(date?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<{ date?: string }>(TIME_SAVED_EVENT, { detail: { date } }));
}
