"use client";

import { Search } from "lucide-react";
import { Avatar } from "./AssigneeMenu";
import type { Person } from "@/lib/types";

/**
 * Profilbilder som filtrerar på person. Tom mängd = alla. "none" = ej tilldelade.
 * Visar bara personer som har ärenden (assigned).
 */
export function PersonFilter({
  people,
  assigned,
  value,
  onChange,
}: {
  people: Person[];
  /** Person-id:n som har ärenden ("none" = det finns ej tilldelade) */
  assigned: Set<string>;
  value: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const shown = people.filter((p) => assigned.has(p.id));
  if (shown.length === 0 && !assigned.has("none")) return null;
  const toggle = (id: string) => {
    const next = new Set(value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  return (
    <div role="group" aria-label="Filtrera på person" className="flex items-center gap-1">
      {shown.map((p) => (
        <PersonToggle
          key={p.id}
          name={p.full_name ?? p.email}
          src={p.avatar_url}
          on={value.has(p.id)}
          dimmed={value.size > 0 && !value.has(p.id)}
          onClick={() => toggle(p.id)}
        />
      ))}
      {assigned.has("none") && (
        <PersonToggle name={null} on={value.has("none")} dimmed={value.size > 0 && !value.has("none")} onClick={() => toggle("none")} />
      )}
      {value.size > 0 && (
        <button type="button" onClick={() => onChange(new Set())} className="ml-1 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
          Visa alla
        </button>
      )}
    </div>
  );
}

function PersonToggle({
  name,
  src,
  on,
  dimmed,
  onClick,
}: {
  name: string | null;
  src?: string | null;
  on: boolean;
  dimmed: boolean;
  onClick: () => void;
}) {
  const label = name ?? "Ej tilldelad";
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`rounded-full p-0.5 ring-2 transition-opacity ${on ? "ring-primary" : "ring-transparent hover:ring-line-strong"} ${
        dimmed ? "opacity-35 hover:opacity-70" : ""
      }`}
    >
      <Avatar name={name} src={src} size="md" />
    </button>
  );
}

/** Sökfält för ärenden (titel eller nyckel). */
export function TaskSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative block">
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Sök ärende…"
        aria-label="Sök ärende på titel eller nyckel"
        className="w-52 rounded-md border border-line bg-surface py-1.5 pl-8 pr-2 text-sm outline-none placeholder:text-muted focus:border-primary"
      />
    </label>
  );
}

/** Matchar ett ärende mot sökningen (titel eller nyckel, t.ex. "web-12"). */
export function matchesSearch(task: { title: string; key: string | null }, query: string) {
  const q = query.trim().toLowerCase();
  return !q || task.title.toLowerCase().includes(q) || (task.key ?? "").toLowerCase().includes(q);
}
