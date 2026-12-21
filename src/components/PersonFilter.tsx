"use client";

import { Search } from "lucide-react";
import { Avatar } from "./AssigneeMenu";
import type { Person } from "@/lib/types";
import { useT } from "./LocaleProvider";

/**
 * Profilbilder som filtrerar på person. Tom mängd = alla. "none" = ärenden som ingen är tilldelad –
 * visas som en streckad ikon sist, när det finns sådana ärenden. Visar bara personer som har ärenden (assigned).
 */
export function PersonFilter({
  people,
  assigned,
  value,
  onChange,
}: {
  people: Person[];
  /** Person-id:n som har ärenden */
  assigned: Set<string>;
  value: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const tr = useT();
  const shown = people.filter((p) => assigned.has(p.id));
  const hasNone = assigned.has("none");
  if (shown.length === 0 && !hasNone) return null;
  const toggle = (id: string) => {
    const next = new Set(value);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  return (
    <div role="group" aria-label={tr("Filtrera på person")} className="flex items-center">
      <span className="avatar-stack flex items-center -space-x-2.5">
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
      </span>
      {hasNone && (
        <span className={shown.length ? "ml-1" : ""}>
          <PersonToggle
            name={null}
            label={tr("Ingen tilldelad")}
            on={value.has("none")}
            dimmed={value.size > 0 && !value.has("none")}
            onClick={() => toggle("none")}
          />
        </span>
      )}
      {value.size > 0 && (
        <button type="button" onClick={() => onChange(new Set())} className="relative ml-4 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-subtle hover:text-ink">
          {tr("Visa alla")}
        </button>
      )}
    </div>
  );
}

function PersonToggle({
  name,
  label: labelProp,
  src,
  on,
  dimmed,
  onClick,
}: {
  name: string | null;
  /** Text för skärmläsare och tooltip (annars namnet) */
  label?: string;
  src?: string | null;
  on: boolean;
  dimmed: boolean;
  onClick: () => void;
}) {
  const tr = useT();
  const label = labelProp ?? name ?? tr("Ingen tilldelad");
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`relative rounded-full p-0.5 ring-2 transition-opacity hover:z-10 ${on ? "z-10 ring-primary" : "ring-transparent hover:ring-line-strong"} ${
        dimmed ? "opacity-35 hover:opacity-70" : ""
      }`}
    >
      <Avatar name={name} src={src} size="md" />
    </button>
  );
}

/** Sökfält för ärenden (titel eller nyckel). */
export function TaskSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const tr = useT();
  return (
    <label className="relative block">
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={tr("Sök ärende…")}
        aria-label={tr("Sök ärende på titel eller nyckel")}
        className="h-[34px] w-52 rounded-md border border-line bg-surface pl-8 pr-2 text-sm outline-none placeholder:text-muted focus:border-primary"
      />
    </label>
  );
}

/** Matchar ett ärende mot sökningen (titel eller nyckel, t.ex. "web-12"). */
export function matchesSearch(task: { title: string; key: string | null }, query: string) {
  const q = query.trim().toLowerCase();
  return !q || task.title.toLowerCase().includes(q) || (task.key ?? "").toLowerCase().includes(q);
}
