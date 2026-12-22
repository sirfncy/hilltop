"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { useT } from "./LocaleProvider";

/** disabled = syns men går inte att välja (t.ex. ett rum som redan är bokat) */
export type SearchOption = { value: string; label: string; hint?: string; disabled?: boolean };

/**
 * Rullgardin man kan skriva i för att söka. Piltangenter flyttar, Enter väljer, Esc stänger.
 * Tomt värde ("") betyder att inget är valt.
 */
export function SearchSelect({
  options,
  value,
  onChange,
  placeholder,
  emptyLabel,
  disabled,
  label,
  size = "md",
  autoFocus,
  onBlur,
}: {
  options: SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Text för "inget valt" som går att välja i listan, t.ex. "Inget särskilt ärende" */
  emptyLabel?: string;
  disabled?: boolean;
  label: string;
  /** sm = 32 px hög, för täta rader där den står bredvid små fält och knappar */
  size?: "md" | "sm";
  /** Får fokus direkt och öppnar listan (t.ex. när den visas efter ett klick på en ikon) */
  autoFocus?: boolean;
  /** När fältet tappar fokus (efter att listan stängts) */
  onBlur?: () => void;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((o) => o.value === value);
  const selectedText = selected ? (selected.hint ? `${selected.hint} · ${selected.label}` : selected.label) : "";

  const q = query.trim().toLowerCase();
  const matches = q ? options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q)) : options;
  const items: SearchOption[] = emptyLabel && !q ? [{ value: "", label: emptyLabel }, ...matches] : matches;

  // Listan får aldrig sticka ut utanför ytan den ligger i (t.ex. det lilla fönstret i Mac-appen) – då rullar
  // ytan i stället för listan. Den öppnas alltid nedåt och höjden anpassas efter platsen under fältet.
  const [maxHeight, setMaxHeight] = useState(256);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const field = input.current?.getBoundingClientRect();
      if (!field) return;
      let bottom = window.innerHeight;
      for (let el = input.current?.parentElement; el; el = el.parentElement) {
        const overflow = getComputedStyle(el).overflowY;
        if (overflow === "visible") continue;
        const box = el.getBoundingClientRect();
        bottom = Math.min(bottom, box.bottom);
      }
      setMaxHeight(Math.max(96, Math.min(256, bottom - field.bottom - 12)));
    };
    measure();
    // Rullar man ytan runt om får listan mer eller mindre plats – men rullning i själva listan ändrar inget
    const scroll = (e: Event) => !list.current?.contains(e.target as Node) && measure();
    window.addEventListener("resize", measure);
    document.addEventListener("scroll", scroll, true);
    return () => {
      window.removeEventListener("resize", measure);
      document.removeEventListener("scroll", scroll, true);
    };
  }, [open]);

  function choose(option: SearchOption) {
    if (option.disabled) return;
    onChange(option.value);
    setOpen(false);
    setQuery("");
    input.current?.blur();
  }

  function move(step: number) {
    const next = Math.max(0, Math.min(items.length - 1, active + step));
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  return (
    <div className={`relative ${size === "sm" ? "" : "mt-1"}`}>
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={input}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        disabled={disabled}
        autoFocus={autoFocus}
        value={open ? query : selectedText}
        placeholder={open && selected ? selectedText : placeholder}
        onFocus={() => {
          setOpen(true);
          setActive(Math.max(0, items.findIndex((o) => o.value === value)));
        }}
        onBlur={() => {
          setOpen(false);
          setQuery("");
          onBlur?.();
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) setOpen(true);
            else move(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            move(-1);
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            if (items[active]) choose(items[active]);
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
            setOpen(false);
            setQuery("");
          }
        }}
        className={`w-full truncate border border-line bg-surface pl-9 pr-9 outline-none ${size === "sm" ? "h-8 rounded-md text-sm" : "h-[38px] rounded-lg"} placeholder:text-muted focus:border-primary disabled:text-muted`}
      />
      {value && !disabled && !open && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label={tr("Rensa valet")}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
        >
          <X size={14} />
        </button>
      )}

      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          style={{ maxHeight }}
          className="absolute inset-x-0 top-full z-10 mt-1 overflow-y-auto overscroll-contain rounded-lg border border-line bg-surface py-1 shadow-lg"
        >
          {items.length === 0 && <li className="px-3 py-2 text-sm text-muted">{tr("Inga träffar")}</li>}
          {items.map((o, i) => (
            <li
              key={o.value || "empty"}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              // mousedown i stället för click så att valet sker innan fältet tappar fokus
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
              onMouseEnter={() => setActive(i)}
              aria-disabled={o.disabled || undefined}
              className={`flex items-center gap-2 px-3 py-1.5 text-sm ${o.disabled ? "cursor-not-allowed text-muted" : "cursor-pointer"} ${i === active ? "bg-subtle" : ""} ${
                o.value ? "" : "text-muted"
              }`}
            >
              {o.hint && (
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${o.disabled ? "bg-subtle text-muted" : "bg-primary-soft text-primary"}`}>{o.hint}</span>
              )}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.value === value && <Check size={14} className="shrink-0 text-primary" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
