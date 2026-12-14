"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { useT } from "./LocaleProvider";

export type FilterOption = { value: string; label: string; hint?: string | null };

/**
 * Knapp som öppnar en lista man kan söka i – för filter ovanför t.ex. ett bräde.
 * "" betyder "alla" (inget filter). Piltangenter flyttar, Enter väljer, Esc stänger.
 */
export function FilterMenu({
  label,
  icon,
  allLabel,
  emptyLabel,
  options,
  value,
  onChange,
  searchPlaceholder,
  variant = "chip",
  required = false,
  neutral = false,
}: {
  /** Behåll vit knapp även när ett val är gjort */
  neutral?: boolean;
  /** Vad som filtreras, för skärmläsare, t.ex. "Projekt" */
  label: string;
  icon?: ReactNode;
  allLabel: string;
  /** Kort text på knappen när inget är valt, t.ex. "Epic" (annars visas allLabel) */
  emptyLabel?: string;
  options: FilterOption[];
  value: string;
  onChange: (value: string) => void;
  searchPlaceholder?: string;
  /** "chip" = liten filterknapp, "title" = sidans rubrik med pil */
  variant?: "chip" | "title";
  /** Ett val måste göras – ingen "alla"-rad */
  required?: boolean;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Öppna åt vänster om listan annars skulle gå utanför skärmen
  const [alignEnd, setAlignEnd] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((o) => o.value === value) ?? null;

  const q = query.trim().toLowerCase();
  const matches = q ? options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q)) : options;
  const items: FilterOption[] = q || required ? matches : [{ value: "", label: allLabel }, ...matches];

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function toggle() {
    if (open) return setOpen(false);
    setQuery("");
    const rect = root.current?.getBoundingClientRect();
    const width = variant === "title" ? 320 : 288;
    setAlignEnd(Boolean(rect && rect.left + width > window.innerWidth - 16));
    setActive(Math.max(0, (required ? options : [{ value: "" }, ...options]).findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function choose(option: FilterOption) {
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  }

  function move(step: number) {
    const next = Math.max(0, Math.min(items.length - 1, active + step));
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div ref={root} className={`relative ${variant === "title" ? "min-w-0" : ""}`}>
      {variant === "title" ? (
        <h1>
          <button
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label={`${label}: ${selected?.label ?? allLabel}. ${tr("Byt")}`}
            onClick={toggle}
            className="-ml-2 flex max-w-full items-center gap-2 rounded-lg px-2 text-left py-0.5 font-display text-[28px] font-medium leading-tight tracking-tight transition-colors hover:bg-subtle"
          >
            <span className="whitespace-nowrap">{selected?.label ?? allLabel}</span>
            <ChevronDown size={22} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
        </h1>
      ) : (
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`${label}: ${selected?.label ?? allLabel}`}
          onClick={toggle}
          className={`flex max-w-64 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm transition-colors ${
            selected && !neutral ? "border-primary-200 bg-surface text-primary hover:border-primary" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink"
          }`}
        >
          {icon}
          <span className="truncate">{selected?.label ?? emptyLabel ?? allLabel}</span>
          <ChevronDown size={14} className="shrink-0 opacity-60" aria-hidden />
        </button>
      )}

      {open && (
        <div className={`absolute ${alignEnd ? "right-0" : "left-0"} z-30 mt-1 rounded-lg ${variant === "title" ? "w-80" : "w-72"} border border-line bg-surface shadow-lg`}>
          <div className="relative border-b border-line">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-label={tr("Sök {what}", { what: label.toLowerCase() })}
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
              value={query}
              placeholder={searchPlaceholder ?? tr("Sök…")}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  move(1);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  move(-1);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  if (items[active]) choose(items[active]);
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              className="w-full rounded-t-lg bg-transparent py-2 pl-8 pr-3 text-sm outline-none placeholder:text-muted"
            />
          </div>
          <ul ref={list} id={listId} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto p-1">
            {items.length === 0 && <li className="px-2 py-1.5 text-sm text-muted">{tr("Inga träffar")}</li>}
            {items.map((o, i) => (
              <li
                key={o.value || "all"}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-subtle" : ""}`}
              >
                <span className={`min-w-0 flex-1 truncate ${o.value ? "" : "text-ink-2"}`}>{o.label}</span>
                {o.hint && <span className="shrink-0 text-xs text-muted">{o.hint}</span>}
                {o.value === value && <Check size={14} className="shrink-0 text-primary" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
