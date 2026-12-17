"use client";

import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Layers, Plus, Search } from "lucide-react";
import { DEFAULT_EPIC_COLOR, EPIC_COLORS, EPIC_COLOR_KEYS, epicColor, type EpicColor } from "@/lib/epicColors";
import type { Epic } from "@/lib/types";
import { useT } from "./LocaleProvider";

/** Liten etikett med epicens namn i epicens färg. */
export function EpicChip({ name, color }: { name: string; color?: string | null }) {
  const tr = useT();
  return (
    <span className={`max-w-32 truncate rounded border px-1.5 py-0.5 font-medium ${epicColor(color).chip}`} title={tr("Epic: {name}", { name })}>
      {name}
    </span>
  );
}

/** Rad med färgprover att välja bland. */
export function ColorSwatches({ value, onChange }: { value: string; onChange: (color: EpicColor) => void }) {
  const radios = useRef<HTMLDivElement>(null);
  useRadioGroup(radios);
  const tr = useT();
  return (
    <div ref={radios} onKeyDown={onRadioGroupKeyDown} role="radiogroup" aria-label={tr("Färg")} className="flex flex-wrap gap-1.5">
      {EPIC_COLOR_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={tr(EPIC_COLORS[key].label)}
          title={tr(EPIC_COLORS[key].label)}
          onClick={() => onChange(key)}
          className={`grid size-5 place-items-center rounded-full ring-offset-2 ring-offset-surface ${EPIC_COLORS[key].dot} ${
            value === key ? "ring-2 ring-ink" : "hover:ring-2 hover:ring-line-strong"
          }`}
        >
          {value === key && <Check size={11} className="text-surface" strokeWidth={3} aria-hidden />}
        </button>
      ))}
    </div>
  );
}

/** Välj epic för en task, eller skapa en ny (med färg) direkt i listan. */
export function EpicMenu({
  epics,
  value,
  onChange,
  onCreate,
  compact = false,
}: {
  epics: Epic[];
  value: string | null;
  onChange: (epicId: string | null) => void;
  onCreate: (name: string, color: EpicColor) => Promise<Epic | null>;
  /** Liten variant för rader i listor */
  compact?: boolean;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [color, setColor] = useState<EpicColor>(DEFAULT_EPIC_COLOR);
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = epics.find((e) => e.id === value) ?? null;

  const q = query.trim().toLowerCase();
  const matches = q ? epics.filter((e) => e.name.toLowerCase().includes(q)) : epics;
  const canCreate = q !== "" && !epics.some((e) => e.name.toLowerCase() === q);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const pick = (id: string | null) => {
    setOpen(false);
    setQuery("");
    if (id !== value) onChange(id);
  };

  const create = async () => {
    if (!query.trim()) return;
    setSaving(true);
    const epic = await onCreate(query, color);
    setSaving(false);
    if (epic) pick(epic.id);
  };

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setColor(DEFAULT_EPIC_COLOR);
          setOpen((o) => !o);
        }}
        aria-label={tr("Epic: {name}. Byt epic", { name: current?.name ?? tr("ingen") })}
        title={current ? tr("Epic: {name}", { name: current.name }) : tr("Välj epic")}
        className={compact ? `flex max-w-full items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-shadow hover:shadow-sm hover:ring-2 hover:ring-primary-200 ${
          current ? epicColor(current.color).chip : "border-dashed border-line-strong text-muted"
        }` : `ml-1.5 inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-shadow hover:shadow-sm ${
          current ? epicColor(current.color).chip : "border-dashed border-line-strong text-muted hover:text-ink"
        }`}
      >
        {compact ? (
          current ? <span className="truncate">{current.name}</span> : <span aria-hidden>–</span>
        ) : (
          <>
            {current ? <Layers size={12} className="shrink-0" aria-hidden /> : <Plus size={12} className="shrink-0" aria-hidden />}
            <span className="truncate">{current?.name ?? tr("Lägg till epic")}</span>
            <ChevronDown size={12} className="shrink-0 opacity-60" aria-hidden />
          </>
        )}
      </button>

      {open && (
        <div className="absolute left-0 z-30 mt-1 w-64 rounded-lg border border-line bg-surface shadow-lg">
          <div className="relative border-b border-line">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input
              autoFocus
              value={query}
              disabled={saving}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (matches[0]) pick(matches[0].id);
                else if (canCreate) create();
              }}
              placeholder={tr("Sök eller skapa epic…")}
              aria-label={tr("Sök epic")}
              className="w-full rounded-t-lg bg-transparent py-2 pl-8 pr-3 text-sm outline-none placeholder:text-muted"
            />
          </div>
          <ul role="listbox" aria-label={tr("Välj epic")} className="max-h-56 overflow-y-auto p-1">
            {(q ? matches : [null, ...epics]).map((e) => (
              <li key={e?.id ?? "none"} role="option" aria-selected={(e?.id ?? null) === value}>
                <button
                  type="button"
                  onClick={() => pick(e?.id ?? null)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  {e ? (
                    <span className={`size-2.5 shrink-0 rounded-full ${epicColor(e.color).dot}`} aria-hidden />
                  ) : (
                    <span className="size-2.5 shrink-0 rounded-full border border-dashed border-line-strong" aria-hidden />
                  )}
                  <span className={`flex-1 truncate ${e ? "" : "text-muted"}`}>{e?.name ?? tr("Ingen")}</span>
                  {(e?.id ?? null) === value && <Check size={14} className="text-primary" />}
                </button>
              </li>
            ))}
            {q && matches.length === 0 && !canCreate && <li className="px-2 py-1.5 text-sm text-muted">{tr("Inga träffar")}</li>}
          </ul>
          {canCreate && (
            <div className="space-y-2.5 border-t border-line p-2">
              <ColorSwatches value={color} onChange={setColor} />
              <button
                aria-busy={saving}
                type="button"
                disabled={saving}
                onClick={create}
                className="flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <Plus size={14} className="shrink-0" />
                <span className="truncate">{saving ? tr("Skapar…") : tr("Skapa epic")}</span>
                <span className="min-w-0 text-xs">
                  <EpicChip name={query.trim()} color={color} />
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
