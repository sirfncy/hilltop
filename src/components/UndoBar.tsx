"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Undo2 } from "lucide-react";
import { onUndoChange, runUndo, settleUndo, type UndoItem } from "@/lib/undo";
import { useT } from "@/components/LocaleProvider";

const VISIBLE_MS = 6000;

/** Raden med "Ångra" längst ner efter att man flyttat, bockat av eller tagit bort något (lib/undo.ts). */
export function UndoBar() {
  const tr = useT();
  const [item, setItem] = useState<UndoItem | null>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    onUndoChange(setItem);
    // Lämnar man sidan görs det som väntade (t.ex. en borttagning)
    const leave = () => settleUndo();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      onUndoChange(null);
      settleUndo();
    };
  }, []);

  useEffect(() => {
    if (!item || paused) return;
    const timer = setTimeout(settleUndo, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [item, paused]);

  // Cmd/Ctrl+Z ångrar det senaste, utom när man skriver i ett fält
  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      runUndo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item]);

  if (!item) return null;
  return createPortal(
    <div
      key={item.id}
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="undo-bar fixed bottom-24 left-1/2 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-full bg-ink py-1.5 pl-4 pr-1.5 text-sm text-surface shadow-float"
    >
      <span className="truncate">{item.message}</span>
      <button
        type="button"
        onClick={runUndo}
        className="inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-full bg-surface/15 px-3 font-medium hover:bg-surface/25"
      >
        <Undo2 size={14} aria-hidden />
        {tr("Ångra")}
      </button>
    </div>,
    document.body,
  );
}
