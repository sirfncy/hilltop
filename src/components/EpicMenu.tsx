"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Layers, Plus, Search } from "lucide-react";
import type { Epic } from "@/lib/types";

/** Liten etikett med epicens namn. */
export function EpicChip({ name }: { name: string }) {
  return (
    <span className="max-w-32 truncate rounded bg-sun-100 px-1.5 py-0.5 font-medium text-sun-900" title={`Epic: ${name}`}>
      {name}
    </span>
  );
}

/** Välj epic för en task, eller skapa en ny direkt i listan. */
export function EpicMenu({
  epics,
  value,
  onChange,
  onCreate,
}: {
  epics: Epic[];
  value: string | null;
  onChange: (epicId: string | null) => void;
  onCreate: (name: string) => Promise<Epic | null>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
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
    const epic = await onCreate(query);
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
          setOpen((o) => !o);
        }}
        aria-label={`Epic: ${current?.name ?? "ingen"}. Byt epic`}
        className={`ml-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-shadow hover:shadow-sm ${
          current ? "border-sun-700/30 bg-sun-100 text-sun-900" : "border-dashed border-line-strong text-muted hover:text-ink"
        }`}
      >
        {current ? <Layers size={12} className="shrink-0" aria-hidden /> : <Plus size={12} className="shrink-0" aria-hidden />}
        <span className="truncate">{current?.name ?? "Lägg till epic"}</span>
        <ChevronDown size={12} className="shrink-0 opacity-60" aria-hidden />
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
              placeholder="Sök eller skapa epic…"
              aria-label="Sök epic"
              className="w-full rounded-t-lg bg-transparent py-2 pl-8 pr-3 text-sm outline-none placeholder:text-muted"
            />
          </div>
          <ul role="listbox" aria-label="Välj epic" className="max-h-56 overflow-y-auto p-1">
            {(q ? matches : [{ id: null, name: "Ingen" }, ...epics]).map((e) => (
              <li key={e.id ?? "none"} role="option" aria-selected={e.id === value}>
                <button
                  type="button"
                  onClick={() => pick(e.id)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  <span className={`flex-1 truncate ${e.id ? "" : "text-muted"}`}>{e.name}</span>
                  {e.id === value && <Check size={14} className="text-primary" />}
                </button>
              </li>
            ))}
            {q && matches.length === 0 && !canCreate && <li className="px-2 py-1.5 text-sm text-muted">Inga träffar</li>}
          </ul>
          {canCreate && (
            <div className="border-t border-line p-1">
              <button
                type="button"
                disabled={saving}
                onClick={create}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <Plus size={14} />
                <span className="truncate">{saving ? "Skapar…" : `Skapa epic ”${query.trim()}”`}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
