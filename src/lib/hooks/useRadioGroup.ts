"use client";

import { useLayoutEffect } from "react";

const RADIOS = '[role="radio"]';

const radiosIn = (group: HTMLElement) =>
  [...group.querySelectorAll<HTMLElement>(RADIOS)].filter(
    (r) => r.closest('[role="radiogroup"]') === group && !(r as HTMLButtonElement).disabled && r.getAttribute("aria-disabled") !== "true",
  );

/**
 * Tangentbord för en grupp med val (role="radiogroup"), som vanliga radioknappar:
 * gruppen blir ett enda Tab-stopp (det valda valet, annars det första).
 * Använd ihop med `onRadioGroupKeyDown` på samma element:
 *   const radios = useRef<HTMLDivElement>(null);
 *   useRadioGroup(radios);
 *   <div ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup">
 */
export function useRadioGroup(ref: React.RefObject<HTMLElement | null>) {
  // Efter varje rendering: bara det valda valet nås med Tab
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group) return;
    const radios = radiosIn(group);
    const checked = radios.find((r) => r.getAttribute("aria-checked") === "true") ?? radios[0];
    for (const r of radios) r.tabIndex = r === checked || r === document.activeElement ? 0 : -1;
  });
}

/** Piltangenterna flyttar mellan valen och väljer (länkar får bara fokus – Enter öppnar dem). Home/End = första/sista. */
export function onRadioGroupKeyDown(e: React.KeyboardEvent<HTMLElement>) {
  if (e.altKey || e.metaKey || e.ctrlKey) return;
  const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
  const edge = e.key === "Home" ? "first" : e.key === "End" ? "last" : null;
  if (!step && !edge) return;
  const radios = radiosIn(e.currentTarget);
  const at = radios.indexOf(document.activeElement as HTMLElement);
  if (at === -1) return;
  e.preventDefault();
  const next = edge === "first" ? radios[0] : edge === "last" ? radios[radios.length - 1] : radios[(at + step + radios.length) % radios.length];
  for (const r of radios) r.tabIndex = r === next ? 0 : -1;
  next.focus();
  if (next.tagName !== "A" && next.getAttribute("aria-checked") !== "true") next.click();
}
