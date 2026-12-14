"use client";

import { useEffect, useRef, useState } from "react";
import { Check, UserRound } from "lucide-react";
import type { Person } from "@/lib/types";
import { useT } from "./LocaleProvider";

export function initials(name: string | null | undefined) {
  if (!name) return "";
  return name
    .split(/[\s.]+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function Avatar({ name, src, size = "sm" }: { name: string | null; src?: string | null; size?: "sm" | "md" }) {
  const dims = size === "sm" ? "size-5 text-[10px]" : "size-7 text-xs";
  if (name && src) {
    // eslint-disable-next-line @next/next/no-img-element -- profilbilder kommer från olika ställen (t.ex. Google)
    return <img src={src} alt="" className={`shrink-0 rounded-full object-cover ${dims}`} />;
  }
  return name ? (
    <span className={`grid shrink-0 place-items-center rounded-full bg-surface font-medium text-ink-2 shadow-sm ring-1 ring-line ${dims}`}>
      {initials(name)}
    </span>
  ) : (
    <span className={`grid shrink-0 place-items-center rounded-full border border-dashed border-line-strong text-muted ${dims}`}>
      <UserRound size={size === "sm" ? 11 : 14} />
    </span>
  );
}

/**
 * Flera avatarer som överlappar lite. Vit ring runt varje gör att de syns mot alla bakgrunder.
 * Med `tooltip` visas namnet (eller `label`) när man hovrar; `max` döljer resten bakom "+N".
 */
export function AvatarStack({
  people,
  size = "sm",
  tooltip = false,
  max,
}: {
  people: { name: string | null; src?: string | null; label?: string }[];
  size?: "sm" | "md";
  tooltip?: boolean;
  max?: number;
}) {
  const shown = max && people.length > max ? people.slice(0, max) : people;
  const rest = people.length - shown.length;
  const tip = (text: string) =>
    tooltip && (
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-xs text-surface opacity-0 shadow-lg transition-opacity group-hover:opacity-100"
      >
        {text}
      </span>
    );
  return (
    <span className="inline-flex items-center">
      {shown.map((p, i) => (
        <span key={i} className="group relative -ml-1.5 rounded-full ring-2 ring-surface first:ml-0">
          <Avatar name={p.name} src={p.src} size={size} />
          {tip(p.label ?? p.name ?? "")}
        </span>
      ))}
      {rest > 0 && (
        <span className={`group relative -ml-1.5 grid place-items-center rounded-full bg-subtle font-medium text-ink-2 ring-2 ring-surface ${size === "sm" ? "size-5 text-[10px]" : "size-7 text-xs"}`}>
          +{rest}
          {tip(people.slice(shown.length).map((p) => p.name).join(", "))}
        </span>
      )}
    </span>
  );
}

/**
 * Knapp med avatar som öppnar en lista med personer.
 * Stoppar klick/drag så att den kan ligga inuti ett dragbart kort.
 */
export function AssigneeMenu({
  people,
  value,
  onChange,
  showName = false,
  size = "sm",
}: {
  people: Person[];
  value: string | null;
  onChange: (personId: string | null) => void;
  showName?: boolean;
  size?: "sm" | "md";
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = people.find((p) => p.id === value) ?? null;
  const label = current?.full_name ?? current?.email ?? null;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (id: string | null) => {
    setOpen(false);
    if (id !== value) onChange(id);
  };

  return (
    <div
      ref={root}
      className="relative"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <button
        type="button"
        draggable={false}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label ? tr("Tilldelad: {name}. Byt person", { name: label }) : tr("Ingen tilldelad. Välj person")}
        title={label ?? tr("Ingen tilldelad")}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-2 rounded-full transition-colors hover:ring-2 hover:ring-primary-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
          showName ? "rounded-md px-1.5 py-1 hover:bg-subtle hover:ring-0" : ""
        }`}
      >
        <Avatar name={label} src={current?.avatar_url} size={showName ? "md" : size} />
        {showName && <span className={`text-sm ${label ? "" : "text-muted"}`}>{label ?? tr("Ingen")}</span>}
      </button>

      {open && (
        <ul
          role="listbox"
          aria-label={tr("Välj person")}
          className="absolute right-0 z-30 mt-1 max-h-64 w-56 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-lg"
        >
          {[{ id: null, full_name: tr("Ingen"), email: null }, ...people].map((p) => {
            const selected = p.id === value;
            const name = p.full_name ?? p.email;
            return (
              <li key={p.id ?? "none"} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onClick={() => pick(p.id)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
                >
                  <Avatar name={p.id ? name : null} src={p.id ? p.avatar_url : null} />
                  <span className={`flex-1 truncate ${p.id ? "" : "text-muted"}`}>{name}</span>
                  {selected && <Check size={14} className="text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
