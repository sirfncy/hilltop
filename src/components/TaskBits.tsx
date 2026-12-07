"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Sparkles, X } from "lucide-react";
import type { Person, Priority } from "@/lib/types";

export const PRIORITY_LABEL: Record<Priority, string> = {
  high: "Hög",
  medium: "Normal",
  low: "Låg",
};
const ORDER: Priority[] = ["high", "medium", "low"];

/** Prio som staplar (som i Linear). Normal visas inte på korten – bara det som sticker ut. */
export function PriorityIcon({ priority, size = 14 }: { priority: Priority; size?: number }) {
  const filled = priority === "high" ? 3 : priority === "medium" ? 2 : 1;
  return (
    <svg role="img" aria-label={`Prio: ${PRIORITY_LABEL[priority]}`} width={size} height={size} viewBox="0 0 16 16" className="shrink-0">
      <title>{PRIORITY_LABEL[priority]}</title>
      {[0, 1, 2].map((i) => (
        <rect
          key={i}
          x={2 + i * 5}
          y={10 - i * 4}
          width={3}
          height={4 + i * 4}
          rx={1}
          className={i < filled ? (priority === "high" ? "fill-ink" : "fill-ink-2") : "fill-line-strong"}
        />
      ))}
    </svg>
  );
}

/** Tagg som öppnar en lista med prioriteter. */
export function PriorityMenu({ value, onChange, compact = false }: { value: Priority; onChange: (p: Priority) => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Prioritet: ${PRIORITY_LABEL[value]}. Byt`}
        onClick={() => setOpen((o) => !o)}
        title={compact ? PRIORITY_LABEL[value] : undefined}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm transition-colors hover:bg-line"
      >
        <PriorityIcon priority={value} />
        {!compact && PRIORITY_LABEL[value]}
        {!compact && <ChevronDown size={12} className="text-muted" aria-hidden />}
      </button>
      {open && (
        <ul role="listbox" aria-label="Välj prioritet" className="absolute left-0 z-30 mt-1 w-40 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {ORDER.map((p) => (
            <li key={p} role="option" aria-selected={p === value}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (p !== value) onChange(p);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
              >
                <PriorityIcon priority={p} />
                <span className="flex-1">{PRIORITY_LABEL[p]}</span>
                {p === value && <Check size={14} className="text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Liten markering för ärenden som Claude skapat (från mejl, Slack eller chatt). */
export function AiBadge({ withLabel = false }: { withLabel?: boolean }) {
  return (
    <span
      title="Skapat av Claude"
      className="inline-flex shrink-0 items-center gap-1 rounded bg-primary-soft px-1 py-0.5 text-[11px] font-medium text-primary"
    >
      <Sparkles size={11} aria-hidden />
      {withLabel ? "Skapat av Claude" : <span className="sr-only">Skapat av Claude</span>}
    </span>
  );
}

export function useClickOutside(ref: React.RefObject<HTMLElement | null>, active: boolean, onOutside: () => void) {
  useEffect(() => {
    if (!active) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onOutside();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onOutside();
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [ref, active, onOutside]);
}

// ---------- @-omnämnanden ----------

const nameOf = (p: Person) => p.full_name ?? p.email ?? "";

/** Vilka personer som nämns med @Namn i en text. */
export function findMentions(text: string, people: Person[]): string[] {
  return people.filter((p) => nameOf(p) && text.includes(`@${nameOf(p)}`)).map((p) => p.id);
}

/** Delar upp text i vanlig text och @Namn (jämna index = text, udda = tagg). */
function splitMentions(text: string, people: Person[]): string[] | null {
  const names = people.map(nameOf).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length || !text.includes("@")) return null;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(@(?:${escaped.join("|")}))`, "g"));
  return parts.length > 1 ? parts : null;
}

/**
 * Textfält där @ öppnar en lista med personer. Valet skrivs in som "@Förnamn Efternamn".
 * Fungerar som en vanlig textarea i övrigt (alla props skickas vidare).
 */
export function MentionTextarea({
  value,
  onValueChange,
  people,
  listBelow = false,
  ...rest
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (v: string) => void;
  people: Person[];
  /** Visa personlistan under fältet i stället för över */
  listBelow?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);

  const matches = query
    ? people.filter((p) => nameOf(p).toLowerCase().includes(query.text.toLowerCase())).slice(0, 6)
    : [];

  function detect(text: string, caret: number) {
    const before = text.slice(0, caret);
    const m = /(^|\s)@([^\s@]{0,30}(?: [^\s@]{0,30})?)$/.exec(before);
    if (m) {
      setQuery({ start: caret - m[2].length - 1, text: m[2] });
      setActive(0);
    } else setQuery(null);
  }

  function pick(p: Person) {
    if (!query || !ref.current) return;
    const caret = ref.current.selectionStart;
    const next = `${value.slice(0, query.start)}@${nameOf(p)} ${value.slice(caret)}`;
    onValueChange(next);
    setQuery(null);
    const pos = query.start + nameOf(p).length + 2;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }

  const parts = splitMentions(value, people);
  const mirror = useRef<HTMLDivElement>(null);

  return (
    <div className="relative">
      {/* Lager under fältet som visar texten med taggarna färgade. Texten i fältet är då genomskinlig, men markören syns. */}
      {parts && (
        <div
          ref={mirror}
          aria-hidden
          className={`${rest.className ?? ""} pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words`}
          style={{ borderColor: "transparent", background: "none", boxShadow: "none" }}
        >
          {parts.map((part, i) =>
            i % 2 === 1 ? (
              <span key={`${i}-${part}`} className="mention-chip">
                {part}
              </span>
            ) : (
              part
            ),
          )}
          {"\n"}
        </div>
      )}
      <textarea
        {...rest}
        className={`${rest.className ?? ""} ${parts ? "relative bg-transparent! text-transparent! caret-ink placeholder:text-muted" : ""}`}
        onScroll={(e) => {
          if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
          rest.onScroll?.(e);
        }}
        ref={ref}
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          detect(e.target.value, e.target.selectionStart);
        }}
        onKeyDown={(e) => {
          if (query && matches.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(matches[active]);
              return;
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setQuery(null);
              return;
            }
          }
          rest.onKeyDown?.(e);
        }}
        onBlur={(e) => {
          setTimeout(() => setQuery(null), 120);
          rest.onBlur?.(e);
        }}
      />
      {query && matches.length > 0 && (
        <ul role="listbox" aria-label="Nämn en person" className={`absolute left-0 z-40 w-60 ${listBelow ? "top-full mt-1" : "bottom-full mb-1"} rounded-lg border border-line bg-surface p-1 shadow-lg`}>
          {matches.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer truncate rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-subtle" : ""}`}
            >
              {nameOf(p)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Text där @Namn (personer i listan) visas med färg och fetare stil. */
export function MentionText({ text, people }: { text: string; people: Person[] }) {
  const parts = splitMentions(text, people);
  if (!parts) return <>{text}</>;
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="mention-chip">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Visar en bild stort ovanpå allt. Esc, krysset eller klick utanför stänger (bara bilden, inte panelen). */
export function Lightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  useEffect(() => {
    // Fångas före panelens egen Esc-lyssnare så att bara bilden stängs
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-[60] grid place-items-center bg-ink/70 p-8" onClick={onClose}>
      <button
        type="button"
        onClick={onClose}
        aria-label="Stäng bilden"
        className="absolute right-5 top-5 grid size-9 place-items-center rounded-full bg-surface text-ink shadow-lg hover:bg-subtle"
      >
        <X size={18} />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- tillfällig länk från Supabase */}
      <img src={src} alt={name} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
      <p className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-md bg-surface/90 px-2 py-1 text-xs text-ink-2">{name}</p>
    </div>
  );
}
