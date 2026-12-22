"use client";

import { useEffect, useId, useRef, useState } from "react";
import { returnFocusTo, useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { Check, ChevronDown, Link as LinkIcon, Sparkles, X } from "lucide-react";
import { resolveTaskKeys, searchTasks } from "@/lib/actions/tasks";
import type { Person, Priority, TaskRef } from "@/lib/types";
import { TaskChip } from "./TaskChip";
import { useT } from "./LocaleProvider";

export const PRIORITY_LABEL: Record<Priority, string> = {
  high: "Hög",
  medium: "Normal",
  low: "Låg",
};
const ORDER: Priority[] = ["high", "medium", "low"];

/** Prio som staplar (som i Linear). Normal visas inte på korten – bara det som sticker ut. */
export function PriorityIcon({ priority, size = 14 }: { priority: Priority; size?: number }) {
  const tr = useT();
  const filled = priority === "high" ? 3 : priority === "medium" ? 2 : 1;
  return (
    <svg role="img" aria-label={tr("Prio: {label}", { label: tr(PRIORITY_LABEL[priority]) })} width={size} height={size} viewBox="0 0 16 16" className="shrink-0">
      <title>{tr(PRIORITY_LABEL[priority])}</title>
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
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={tr("Prioritet: {label}. Byt", { label: tr(PRIORITY_LABEL[value]) })}
        onClick={() => setOpen((o) => !o)}
        title={compact ? tr(PRIORITY_LABEL[value]) : undefined}
        className={`inline-flex items-center gap-1.5 rounded-md px-1.5 text-sm transition-colors hover:bg-line ${compact ? "py-1" : "h-9"}`}
      >
        <PriorityIcon priority={value} />
        {!compact && tr(PRIORITY_LABEL[value])}
        {!compact && <ChevronDown size={12} className="text-muted" aria-hidden />}
      </button>
      {open && (
        <ul role="listbox" aria-label={tr("Välj prioritet")} className="absolute left-0 z-30 mt-1 w-40 rounded-lg border border-line bg-surface p-1 shadow-lg">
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
                <span className="flex-1">{tr(PRIORITY_LABEL[p])}</span>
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
/** Liten ikon bredvid ett estimat som Claude har föreslagit – försvinner när någon ändrar estimatet. */
export function AiEstimateMark({ label = "Uppskattat av Claude" }: { label?: string }) {
  const tr = useT();
  return (
    <span title={tr(label)} className="inline-flex shrink-0 text-primary">
      <Sparkles size={11} aria-hidden />
      <span className="sr-only">{tr(label)}</span>
    </span>
  );
}

export function AiBadge({ withLabel = false }: { withLabel?: boolean }) {
  const tr = useT();
  return (
    <span
      title={tr("Skapat av Claude")}
      className="inline-flex shrink-0 items-center gap-1 rounded bg-primary-soft px-1 py-0.5 text-[11px] font-medium text-primary"
    >
      <Sparkles size={11} aria-hidden />
      {withLabel ? tr("Skapat av Claude") : <span className="sr-only">{tr("Skapat av Claude")}</span>}
    </span>
  );
}

export function useClickOutside(ref: React.RefObject<HTMLElement | null>, active: boolean, onOutside: () => void) {
  // Senaste funktionen i en ref: de flesta skickar en ny varje gång, och lyssnarna ska inte kopplas om för det
  const latest = useRef(onOutside);
  useEffect(() => {
    latest.current = onOutside;
  });
  useEffect(() => {
    if (!active) return;
    const onOutside = () => latest.current();
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onOutside();
    // Esc stänger bara menyn – inte sidopanelen den ligger i (fångas före panelens egen lyssnare)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onOutside();
    };
    const root = ref.current;
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc, true);
      // Fokus tillbaka till menyknappen om det låg i menyn som just stängdes
      returnFocusTo(root);
    };
  }, [ref, active]);
}

// ---------- @-omnämnanden ----------

const nameOf = (p: Person) => p.full_name ?? p.email ?? "";

/** Vilka personer som nämns med @Namn i en text. */
export function findMentions(text: string, people: Person[]): string[] {
  // Längsta namnet vinner, så "@Ali Khan" inte också räknas som "@Ali"
  const parts = splitMentions(text, people);
  if (!parts) return [];
  const named = new Set(parts.filter((_, i) => i % 2 === 1).map((tag) => tag.slice(1)));
  return people.filter((p) => named.has(nameOf(p))).map((p) => p.id);
}

/** Delar upp text i vanlig text och @Namn (jämna index = text, udda = tagg). */
function splitMentions(text: string, people: Person[]): string[] | null {
  const names = people.map(nameOf).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length || !text.includes("@")) return null;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(@(?:${escaped.join("|")}))`, "g"));
  return parts.length > 1 ? parts : null;
}

type Candidate = { id: string; label: string; sub?: string };

/**
 * Textfält där @ öppnar en lista med personer och # en lista med ärenden (sök på titel/nyckel).
 * Valet skrivs in som "@Förnamn Efternamn" respektive "#NYCKEL". Fungerar som en vanlig
 * textarea i övrigt (alla props skickas vidare).
 */
export function MentionTextarea({
  value,
  onValueChange,
  people,
  listBelow = false,
  linkTasks = false,
  excludeTaskId,
  textareaRef,
  ...rest
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (v: string) => void;
  people: Person[];
  /** Visa listan under fältet i stället för över */
  listBelow?: boolean;
  /** Låt # söka upp ärenden att länka, som @ söker upp personer */
  linkTasks?: boolean;
  /** Ärendet som skrivs i – föreslås inte sig självt */
  excludeTaskId?: string;
  /** Ger åtkomst till den underliggande textarean, t.ex. för en formateringsknapprad */
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const tr = useT();
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? own;
  const [query, setQuery] = useState<{ trigger: "@" | "#"; start: number; text: string } | null>(null);
  const [active, setActive] = useState(0);
  const [taskMatches, setTaskMatches] = useState<TaskRef[]>([]);

  const personMatches = query && query.trigger === "@" ? people.filter((p) => nameOf(p).toLowerCase().includes(query.text.toLowerCase())).slice(0, 6) : [];
  const matches: Candidate[] =
    query?.trigger === "#"
      ? taskMatches.map((t) => ({ id: t.id, label: t.key ?? t.title, sub: t.key ? t.title : undefined }))
      : personMatches.map((p) => ({ id: p.id, label: nameOf(p) }));

  useEffect(() => {
    if (!linkTasks || query?.trigger !== "#") return;
    let alive = true;
    const id = setTimeout(() => {
      searchTasks(query.text, excludeTaskId)
        .then((found) => alive && setTaskMatches(found))
        .catch(() => alive && setTaskMatches([]));
    }, 150);
    return () => {
      alive = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- excludeTaskId och linkTasks ändras inte under skrivandet
  }, [query?.trigger === "#" ? query.text : null]);

  function detect(text: string, caret: number) {
    const before = text.slice(0, caret);
    const m = /(^|\s)@([^\s@]{0,30}(?: [^\s@]{0,30})?)$/.exec(before);
    if (m) {
      setQuery({ trigger: "@", start: caret - m[2].length - 1, text: m[2] });
      setActive(0);
      return;
    }
    if (linkTasks) {
      const h = /(^|\s)#([^\s#]{0,40})$/.exec(before);
      if (h) {
        setQuery({ trigger: "#", start: caret - h[2].length - 1, text: h[2] });
        setActive(0);
        return;
      }
    }
    setQuery(null);
  }

  function pick(c: Candidate) {
    if (!query || !ref.current) return;
    const caret = ref.current.selectionStart;
    const inserted = `${query.trigger}${c.label}`;
    const next = `${value.slice(0, query.start)}${inserted} ${value.slice(caret)}`;
    onValueChange(next);
    setQuery(null);
    const pos = query.start + inserted.length + 1;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }

  const parts = splitMentions(value, people);
  const mirror = useRef<HTMLDivElement>(null);
  const listId = useId();
  const listOpen = query !== null && matches.length > 0;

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
        // Skärmläsaren läser upp det markerade förslaget medan fokus stannar i fältet
        aria-autocomplete="list"
        aria-controls={listOpen ? listId : undefined}
        aria-activedescendant={listOpen && active < matches.length ? `${listId}-${active}` : undefined}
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
        <ul
          id={listId}
          role="listbox"
          aria-label={query.trigger === "#" ? tr("Länka ett ärende") : tr("Nämn en person")}
          className={`absolute left-0 z-40 w-64 ${listBelow ? "top-full mt-1" : "bottom-full mb-1"} rounded-lg border border-line bg-surface p-1 shadow-lg`}
        >
          {matches.map((c, i) => (
            <li
              key={c.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(c);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-1.5 truncate rounded-md px-2 py-1.5 text-sm ${i === active ? "bg-subtle" : ""}`}
            >
              <span className="truncate">{c.label}</span>
              {c.sub && <span className="truncate text-xs text-muted">{c.sub}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TASK_KEY = /\b([A-Z][A-Z0-9]{1,9}-\d{1,6})\b/g;
type ResolvedTask = TaskRef & { project_id: string | null };
/** Redan uppslagna nycklar (null = finns inte), delas av alla texter på sidan. */
const keyCache = new Map<string, ResolvedTask | null>();

/** Slår upp ärendenycklar i texten och ger tillbaka dem som hittats. Tomt tills svaret kommit. */
function useTaskKeys(text: string, enabled: boolean): Map<string, ResolvedTask | null> {
  const [, bump] = useState(0);
  const keys = enabled ? [...new Set(text.match(TASK_KEY) ?? [])] : [];
  const missing = keys.filter((k) => !keyCache.has(k)).join(",");
  useEffect(() => {
    if (!missing) return;
    const list = missing.split(",");
    let alive = true;
    resolveTaskKeys(list)
      .then((found) => {
        for (const k of list) keyCache.set(k, found[k] ?? null);
      })
      // Gick inte att slå upp: spara inget, så att nycklarna söks på nytt nästa gång texten visas
      .catch(() => {})
      .finally(() => alive && bump((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [missing]);
  return keyCache;
}

const URL_RE = /https?:\/\/[^\s<>"']+/;
const BOLD_RE = /\*\*([^*\n]+)\*\*/;
// _kursiv_ bara som egna ord, så att t.ex. fil_namn_här inte blir kursivt
const ITALIC_RE = /(?<![\w])_([^_\n]+)_(?![\w])/;
const STRIKE_RE = /~~([^~\n]+)~~/;
const CODE_RE = /`([^`\n]+)`/;
// "#" framför en nyckel (så skrivs länkade ärenden in) visas inte – bara kortet
const RICH_TEXT = new RegExp(
  `(${URL_RE.source})|${BOLD_RE.source}|${ITALIC_RE.source}|${STRIKE_RE.source}|${CODE_RE.source}|#?\\b([A-Z][A-Z0-9]{1,9}-\\d{1,6})\\b`,
  "g",
);

/** Kortar en lång URL till domän + lite av sökvägen, för en kompakt chip. */
function shortenUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 1 ? (u.pathname.length > 18 ? `${u.pathname.slice(0, 18)}…` : u.pathname) : "";
    return `${u.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return url.length > 42 ? `${url.slice(0, 42)}…` : url;
  }
}

/** En lång URL som en kompakt chip i stället för hela länken. */
export function UrlChip({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={url}
      className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 align-middle text-sm text-primary hover:border-line-strong hover:bg-subtle hover:underline"
    >
      <LinkIcon size={12} className="shrink-0" aria-hidden />
      <span className="truncate">{shortenUrl(url)}</span>
    </a>
  );
}

/** Vanlig text där ärendenycklar blir ärendekort, långa URL:er kompakta chips och **fet**, _kursiv_, ~~genomstruken~~ och `kod` formateras. */
function withRichText(text: string, found: Map<string, ResolvedTask | null>, keyPrefix: string): React.ReactNode {
  const matches = [...text.matchAll(RICH_TEXT)];
  if (!matches.length) return text;
  const nodes: React.ReactNode[] = [];
  let last = 0;
  matches.forEach((m, i) => {
    const idx = m.index ?? 0;
    if (idx > last) nodes.push(text.slice(last, idx));
    const full = m[0];
    if (m[1]) {
      nodes.push(<UrlChip key={`${keyPrefix}-u-${i}`} url={full} />);
    } else if (m[2] != null) {
      nodes.push(<strong key={`${keyPrefix}-b-${i}`}>{m[2]}</strong>);
    } else if (m[3] != null) {
      nodes.push(<em key={`${keyPrefix}-i-${i}`}>{m[3]}</em>);
    } else if (m[4] != null) {
      nodes.push(<s key={`${keyPrefix}-s-${i}`}>{m[4]}</s>);
    } else if (m[5] != null) {
      nodes.push(
        <code key={`${keyPrefix}-c-${i}`} className="rounded bg-subtle px-1 py-px font-mono text-[0.85em] text-ink">
          {m[5]}
        </code>,
      );
    } else {
      const key = m[6];
      const t = found.get(key);
      if (t) {
        const href = t.project_id ? `/kunder/${t.project_id}?arende=${t.id}` : null;
        nodes.push(<TaskChip key={`${keyPrefix}-k-${i}`} title={t.title} taskKey={key} status={t.status} href={href} />);
      } else nodes.push(full);
    }
    last = idx + full.length;
  });
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/**
 * Text där @Namn (personer i listan) visas med färg och fetare stil.
 * Med `linkTasks` blir ärendenycklar som "HT-42" ärendekort och långa URL:er kompakta chips
 * (används i kommentarer och anteckningar).
 */
export function MentionText({ text: raw, people, linkTasks = false }: { text: string; people: Person[]; linkTasks?: boolean }) {
  // "- " i början av en rad blir en punktlista (skrivs in via formateringsknappen vid kommentarer)
  const text = linkTasks ? raw.replace(/^- /gm, "• ") : raw;
  const found = useTaskKeys(text, linkTasks);
  const plain = (s: string, k: string) => (linkTasks ? withRichText(s, found, k) : s);
  const line = (s: string, k: string) => {
    const parts = splitMentions(s, people);
    if (!parts) return plain(s, k);
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <span key={`${k}-${i}`} className="mention-chip">
          {part}
        </span>
      ) : (
        <span key={`${k}-${i}`}>{plain(part, `${k}-${i}`)}</span>
      ),
    );
  };
  if (!linkTasks || !/^> /m.test(text)) return <>{line(text, "t")}</>;
  // "> " i början av en rad blir ett citat med ett streck till vänster
  const rows = text.split("\n");
  return (
    <>
      {rows.map((r, i) => (
        <span key={i}>
          {r.startsWith("> ") ? <span className="inline-block w-full border-l-2 border-line-strong pl-2.5 text-muted">{line(r.slice(2), `q${i}`)}</span> : line(r, `r${i}`)}
          {i < rows.length - 1 && "\n"}
        </span>
      ))}
    </>
  );
}

/** Visar en bild stort ovanpå allt. Esc, krysset eller klick utanför stänger (bara bilden, inte panelen). */
export function Lightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const tr = useT();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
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
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-[60] grid place-items-center bg-scrim/70 p-8" onClick={onClose}>
      <button
        type="button"
        onClick={onClose}
        aria-label={tr("Stäng bilden")}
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
