"use client";

import { useEffect, useRef } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

// Den senast öppnade dialogen ligger överst och är den som tar emot Tab/Esc
const stack: symbol[] = [];

/**
 * Håller tangentbordsfokus inne i en dialog/panel medan den är öppen:
 * - Tab och Shift+Tab går runt inne i dialogen i stället för till sidan bakom
 * - Esc anropar `onEscape` (om den finns)
 * - när dialogen stängs går fokus tillbaka till knappen som öppnade den
 */
export function useFocusTrap(
  ref: React.RefObject<HTMLElement | null>,
  onEscape?: () => void,
  /** "first" = första knappen/fältet får fokus, "container" = själva dialogen (som tidigare i panelerna) */
  initial: "first" | "container" = "first",
) {
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });

  useEffect(() => {
    const id = Symbol("trap");
    stack.push(id);
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) {
      const auto = el.querySelector<HTMLElement>("[autofocus]");
      (auto ?? (initial === "first" ? el.querySelector<HTMLElement>(FOCUSABLE) : null) ?? el).focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id || !ref.current) return;
      if (e.key === "Escape" && escape.current) {
        escape.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (items.length === 0) {
        e.preventDefault();
        ref.current.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const inside = ref.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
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
      // Tillbaka till det som öppnade dialogen (om det finns kvar på sidan)
      if (opener && opener.isConnected && typeof opener.focus === "function") opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- körs en gång när dialogen öppnas
  }, [ref]);
}
