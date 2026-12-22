import { unstable_isUnrecognizedActionError } from "next/navigation";
import { savesUnderway } from "@/lib/saves";

/*
 * Flikar som var öppna när en ny version av Hilltop publicerades laddas om, så att de får den nya versionen.
 * Sidbyten sköter Next själv; här fångas flikar som står kvar på samma sida.
 */

const RELOADED_AT = "hilltop-stale-reload";
const RELOADED_FOR = "hilltop-version";

/** Står det text i något av fälten som skulle försvinna om sidan laddades om? Hellre ett ja för mycket. */
function hasTypedText(fields: string): boolean {
  return [...document.querySelectorAll<HTMLElement>(fields)].some((el) => {
    if (el instanceof HTMLInputElement) return /^(text|url|email|search|tel|number)$/.test(el.type) && el.value.trim() !== "";
    if (el instanceof HTMLTextAreaElement) return el.value.trim() !== "";
    return (el.textContent ?? "").trim() !== "";
  });
}

/**
 * En sparning från en gammal flik som servern inte längre känner igen ("Failed to find Server Action"): ladda om,
 * om ingen skriven text kan gå förlorad. Högst en gång per minut, så att ett annat fel aldrig kan ge en loop.
 */
export function reloadIfStaleVersion(error: unknown): boolean {
  if (typeof window === "undefined" || !unstable_isUnrecognizedActionError(error)) return false;
  if (hasTypedText('textarea, [contenteditable="true"], [role="dialog"] input, input:focus')) return false;
  if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < 60_000) return false;
  sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  window.location.reload();
  return true;
}

/** Publiceringen som fliken laddades från (sätts på <html> i layout.tsx). Tom lokalt: då görs ingen koll. */
const mine = typeof document === "undefined" ? undefined : document.documentElement.dataset.version;
let newer: string | undefined;
let returnedAt = 0;

/** Varje läsning (read.ts) talar om vilken publicering som svarade. */
export function noticeVersion(version: string | undefined) {
  if (!mine || !version || version === mine) return;
  newer = version;
  reloadIfUnnoticed();
}

/** Laddar om när det inte stör: fliken är gömd eller visades nyss igen, och inget är skrivet, öppet eller på väg att sparas. */
function reloadIfUnnoticed() {
  if (!newer || sessionStorage.getItem(RELOADED_FOR) === newer) return;
  if (!document.hidden && Date.now() - returnedAt > 4000) return;
  if (savesUnderway() || document.querySelector('[role="dialog"], dialog[open]') || hasTypedText('textarea, [contenteditable="true"], input')) return;
  sessionStorage.setItem(RELOADED_FOR, newer);
  window.location.reload();
}

/** Håller koll på när fliken göms och visas. */
export function watchVersion() {
  const onChange = () => {
    returnedAt = Date.now();
    reloadIfUnnoticed();
  };
  window.addEventListener("focus", onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    window.removeEventListener("focus", onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}
