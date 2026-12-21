"use client";

import { useEffect, useRef } from "react";

export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

// Den senast öppnade dialogen ligger överst och är den som tar emot Tab/Esc
const stack: symbol[] = [];

// Det som senast tappade fokus. Behövs när ett fält i dialogen (autoFocus) hunnit ta fokus innan
// fällan startar – då är det det här, inte fältet, som öppnade dialogen.
let lastBlurred: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusout", (e) => {
    if (e.target instanceof HTMLElement) lastBlurred = e.target;
  }, true);
}

/** Synlig och går att nå med Tab (dolda element och stängda menyer räknas inte) */
function tabbable(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (n) => n === document.activeElement || (n.offsetParent !== null || getComputedStyle(n).position === "fixed") && getComputedStyle(n).visibility !== "hidden" && !n.closest("[inert]"),
  );
}

/**
 * Håller tangentbordsfokus inne i en dialog/panel medan den är öppen:
 * - Tab och Shift+Tab går runt inne i dialogen i stället för till sidan bakom
 * - Esc anropar `onEscape` (om den finns)
 * - när dialogen stängs går fokus tillbaka till knappen som öppnade den
 * `active` = false för dialoger som alltid finns i komponenten men bara visas ibland.
 */
export function useFocusTrap(
  ref: React.RefObject<HTMLElement | null>,
  onEscape?: () => void,
  /** "first" = första knappen/fältet får fokus, "container" = själva dialogen (som tidigare i panelerna) */
  initial: "first" | "container" = "first",
  active = true,
) {
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  useEffect(() => {
    if (!active) return;
    const id = Symbol("trap");
    stack.push(id);
    const el = ref.current;
    let opener = document.activeElement as HTMLElement | null;
    if (el && opener && el.contains(opener)) opener = lastBlurred && !el.contains(lastBlurred) ? lastBlurred : null;
    if (el && !el.contains(document.activeElement)) {
      const auto = el.querySelector<HTMLElement>("[autofocus]");
      (auto ?? (initial === "first" ? tabbable(el)[0] : null) ?? el).focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id || !ref.current) return;
      // defaultPrevented: ett fält eller en meny i dialogen har redan tagit hand om Esc (t.ex. stängt namnlistan)
      if (e.key === "Escape" && escape.current && !e.defaultPrevented) {
        escape.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = tabbable(ref.current);
      if (items.length === 0) {
        e.preventDefault();
        ref.current.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const inside = ref.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = stack.indexOf(id);
      if (i !== -1) stack.splice(i, 1);
      // Tillbaka till det som öppnade dialogen (om det finns kvar på sidan). Efter en bildruta, så att
      // dialogen hunnit försvinna och fokus inte fastnar på body.
      if (opener && opener !== document.body && typeof opener.focus === "function") {
        const back = opener;
        requestAnimationFrame(() => {
          const now = document.activeElement;
          if (back.isConnected && (!now || now === document.body || !now.isConnected)) back.focus({ preventScroll: true });
        });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- körs när dialogen öppnas
  }, [ref, active]);
}

/**
 * När en meny/popup stänger: om fokus låg i den (och nu hamnat på sidan i stort) går det tillbaka
 * till knappen som öppnade den, så att man kan fortsätta med Tab därifrån.
 */
export function returnFocusTo(root: HTMLElement | null) {
  if (!root) return;
  const trigger = root.querySelector<HTMLElement>("[aria-expanded]") ?? root.querySelector<HTMLElement>(FOCUSABLE);
  requestAnimationFrame(() => {
    const now = document.activeElement;
    const lost = !now || now === document.body || !now.isConnected;
    const wasHere = !!lastBlurred && (!lastBlurred.isConnected || root.contains(lastBlurred));
    if (lost && wasHere && trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
}
