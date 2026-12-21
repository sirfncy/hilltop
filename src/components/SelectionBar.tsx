"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCheck, ChevronUp, X } from "lucide-react";
import { useClickOutside } from "@/components/TaskBits";
import { useT } from "@/components/LocaleProvider";

/**
 * Raden som dyker upp längst ner när man markerat flera ärenden (Cmd/Ctrl- eller Skift-klick).
 * Ligger över verktygsraden; Esc avmarkerar och Cmd/Ctrl+A markerar alla som syns.
 */
export function SelectionBar({
  count,
  onClear,
  onSelectAll,
  children,
}: {
  count: number;
  onClear: () => void;
  /** Saknas när allt redan är markerat */
  onSelectAll?: () => void;
  children: React.ReactNode;
}) {
  const tr = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // En öppen panel, dialog eller ett fält äger tangenterna: då rörs inte markeringen
      const el = e.target as HTMLElement | null;
      const typing = el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? "");
      if (e.defaultPrevented || typing || document.querySelector('[role="dialog"]')) return;
      if (e.key === "Escape") return onClear();
      if (onSelectAll && e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onSelectAll();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClear, onSelectAll]);

  return createPortal(
    <div
      role="toolbar"
      aria-label={tr("Åtgärder för markerade ärenden")}
      // Under paneler och dialoger (z-40 och uppåt): öppnas ett ärende ligger raden bakom det, inte ovanpå
      className="selection-bar fixed bottom-24 left-1/2 z-[35] flex max-w-[calc(100vw-2rem)] items-center gap-1 rounded-full bg-ink py-1.5 pl-4 pr-1.5 text-sm text-surface shadow-float"
    >
      <span className="mr-2 whitespace-nowrap font-medium tabular-nums">{tr("{n} markerade", { n: count })}</span>
      {children}
      {onSelectAll && (
        <button
          type="button"
          onClick={onSelectAll}
          aria-label={tr("Markera alla")}
          title={tr("Markera alla")}
          className="ml-1 inline-flex size-[30px] shrink-0 items-center justify-center rounded-full hover:bg-surface/15"
        >
          <CheckCheck size={15} aria-hidden />
        </button>
      )}
      <button
        type="button"
        onClick={onClear}
        aria-label={tr("Avmarkera")}
        title={tr("Avmarkera")}
        className="ml-1 inline-flex size-[30px] shrink-0 items-center justify-center rounded-full hover:bg-surface/15"
      >
        <X size={15} aria-hidden />
      </button>
    </div>,
    document.body,
  );
}

/** En knapp i raden med en meny som öppnas uppåt. */
export function SelectionMenu<T extends string | null>({
  label,
  icon,
  items,
  onOpen,
  onPick,
  empty,
}: {
  /** Visas när listan är tom */
  empty?: string;
  label: string;
  icon: React.ReactNode;
  /** null = hämtas fortfarande */
  items: { id: T; label: string }[] | null;
  onOpen?: () => void;
  onPick: (id: T) => void;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen((o) => !o);
        }}
        title={label}
        className="inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full bg-surface/15 px-3 font-medium max-sm:px-2.5 hover:bg-surface/25 aria-expanded:bg-surface/25"
      >
        {icon}
        <span className="max-sm:sr-only">{label}</span>
        <ChevronUp size={13} aria-hidden className="opacity-70 max-sm:hidden" />
      </button>
      {open && (
        <ul role="menu" className="absolute bottom-full left-0 mb-2 max-sm:fixed max-sm:inset-x-4 max-sm:bottom-40 max-sm:w-auto max-h-72 w-60 overflow-y-auto rounded-lg border border-line bg-surface p-1 text-ink shadow-lg">
          {items == null && <li className="px-2 py-1.5 text-sm text-muted">{tr("Hämtar …")}</li>}
          {items?.length === 0 && empty && <li className="px-2 py-1.5 text-sm text-muted">{empty}</li>}
          {items?.map((it) => (
            <li key={it.id ?? "none"} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onPick(it.id);
                }}
                className="block w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
              >
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
