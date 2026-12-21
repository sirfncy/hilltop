"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

/** sm = 20 px (rader), card = 24 px (ärendekort på brädet), md = 28 px */
type AvatarSize = "sm" | "card" | "md";
const AVATAR_DIMS: Record<AvatarSize, string> = { sm: "size-5 text-[10px]", card: "size-6 text-[11px]", md: "size-7 text-xs" };

export function Avatar({ name, src, size = "sm" }: { name: string | null; src?: string | null; size?: AvatarSize }) {
  const dims = AVATAR_DIMS[size];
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
      <UserRound size={size === "sm" ? 11 : size === "card" ? 12 : 14} />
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
  size?: AvatarSize;
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const current = people.find((p) => p.id === value) ?? null;
  const label = current?.full_name ?? current?.email ?? null;
  type Option = { id: string | null; full_name: string | null; email: string | null; avatar_url?: string | null };
  const options: Option[] = [{ id: null, full_name: tr("Ingen"), email: null, avatar_url: null }, ...people];

  // Listan ritas ovanpå sidan (portal), så att den aldrig klipps av en kolumn eller panel med egen rullning.
  // Den läggs under knappen – eller ovanför om det inte får plats – och hålls inom fönstret.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const width = Math.min(224, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 260 && above > below;
    setPos(
      up
        ? { left, width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(256, above) }
        : { left, width, top: r.bottom + 4, maxHeight: Math.min(256, below) },
    );
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => root.current?.contains(t as Node) || menu.current?.contains(t as Node);
    const close = (e: MouseEvent) => !inside(e.target) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    // Rullar sidan eller kolumnen följer inte listan med – stäng den hellre
    const scroll = (e: Event) => !inside(e.target) && setOpen(false);
    const resize = () => setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  // Fokus till valt namn när listan öppnas, så att man kan välja med piltangenterna
  useEffect(() => {
    if (!open || !pos) return;
    const items = menu.current?.querySelectorAll<HTMLButtonElement>("button");
    const selected = Math.max(0, options.findIndex((o) => o.id === value));
    items?.[selected]?.focus({ preventScroll: true });
    items?.[selected]?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bara när listan öppnas
  }, [open, pos]);

  const pick = (id: string | null) => {
    setOpen(false);
    button.current?.focus();
    if (id !== value) onChange(id);
  };

  function onMenuKey(e: React.KeyboardEvent) {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = (n: number) => {
      e.preventDefault();
      items[Math.max(0, Math.min(items.length - 1, n))]?.focus();
    };
    if (e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(items.length - 1);
    else if (e.key === "Tab") {
      // Tab lämnar listan och fortsätter från knappen
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    }
  }

  return (
    <div
      ref={root}
      className="relative"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Tangenter i menyn ska inte nå raden/kortet bakom. Esc stänger listan här, eftersom
        // lyssnaren på document aldrig nås när händelsen stoppas; stängd meny släpper igenom Esc.
        if (e.key === "Escape") {
          if (!open) return;
          setOpen(false);
          button.current?.focus();
        }
        e.stopPropagation();
      }}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <button
        ref={button}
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

      {open &&
        pos &&
        createPortal(
          <ul
            ref={menu}
            role="listbox"
            aria-label={tr("Välj person")}
            onKeyDown={onMenuKey}
            style={pos}
            className="fixed z-[60] overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-lg"
          >
            {options.map((p) => {
              const selected = p.id === value;
              const name = p.full_name ?? p.email;
              return (
                <li key={p.id ?? "none"} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    onClick={() => pick(p.id)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none! hover:bg-subtle focus-visible:bg-subtle"
                  >
                    <Avatar name={p.id ? name : null} src={p.id ? p.avatar_url : null} />
                    <span className={`flex-1 truncate ${p.id ? "" : "text-muted"}`}>{name}</span>
                    {selected && <Check size={14} className="text-primary" />}
                  </button>
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </div>
  );
}
