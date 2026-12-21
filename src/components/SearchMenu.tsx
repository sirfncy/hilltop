"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/hooks/useFocusTrap";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  Clock,
  ExternalLink,
  FileText,
  FolderKanban,
  Building2,
  Layers,
  ListTodo,
  Package,
  Search,
  SquareCheck,
  StickyNote,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { getRecentHits, searchEverything, type SearchCategory, type SearchHit } from "@/lib/actions/search";
import { canSee, adminNav, mainNav } from "@/lib/navigation";
import { useTimeZone } from "@/components/TimeZoneProvider";
import { formatInTz } from "@/lib/timezone";
import { dateLocale, t, type Locale } from "@/lib/i18n";
import { openNote } from "@/lib/dockEvents";
import type { AppRole } from "@/lib/types";

type Group = SearchCategory | "page" | "recent";

/** Ordningen kategorierna visas i. */
const GROUPS: { key: Group; label: string; icon: LucideIcon }[] = [
  { key: "recent", label: "Senaste", icon: Clock },
  { key: "page", label: "Sidor", icon: FolderKanban },
  { key: "project", label: "Kunder", icon: Building2 },
  { key: "task", label: "Ärenden", icon: SquareCheck },
  { key: "meeting", label: "Möten", icon: CalendarDays },
  { key: "epic", label: "Epics", icon: Layers },
  { key: "release", label: "Releaser", icon: Package },
  { key: "document", label: "Dokument", icon: FileText },
  { key: "note", label: "Anteckningar", icon: StickyNote },
  { key: "todo", label: "Snabbuppgifter", icon: ListTodo },
  { key: "person", label: "Personer", icon: UserRound },
];

type Row = { id: string; group: Group; title: string; detail: string | null; href: string | null; url?: string; icon: LucideIcon };

/** Sökknappen vid loggan (och Ctrl/⌘ + K): realtidssök över allt, sorterat i kategorier. */
/** Händelse som öppnar sökningen (skickas av kortkommandot "/"). */
export const OPEN_SEARCH_EVENT = "hilltop:open-search";

export function SearchMenu({
  role,
  locale,
  shortcut = true,
  customer = false,
  trigger,
}: {
  role: AppRole;
  locale: Locale;
  /** Kund: söker bara i sina projekt, inga sidor i appen. */
  customer?: boolean;
  /** Ctrl/⌘ + K. Av för den extra knappen i mobilens toppbalk, så att bara en lyssnar. */
  shortcut?: boolean;
  /** Egen knapp i stället för förstoringsglaset (t.ex. i verktygsraden till höger) */
  trigger?: (open: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, undefined, "first", open);
  const list = useRef<HTMLDivElement>(null);
  const latest = useRef(0);
  const router = useRouter();
  const tz = useTimeZone();

  const close = () => {
    setOpen(false);
    setQuery("");
    setHits([]);
    setLoading(false);
    setActive(0);
    latest.current++;
  };

  // Genväg: Ctrl/⌘ + K
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    // "/" (kortkommandona i KeyboardShortcuts) öppnar också sökningen
    const onOpen = () => setOpen(true);
    document.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
    };
  }, [shortcut]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  // Senast öppnade ärenden – visas innan man hunnit skriva något.
  useEffect(() => {
    if (!open) return;
    getRecentHits()
      .then(setRecent)
      .catch(() => setRecent([]));
  }, [open]);

  // Realtid: sök medan man skriver. Gamla svar som kommer sent kastas bort.
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    const id = ++latest.current;
    if (!q) return;
    const timer = setTimeout(() => {
      searchEverything(q)
        .then((res) => id === latest.current && setHits(res))
        .catch(() => id === latest.current && setHits([]))
        .finally(() => id === latest.current && setLoading(false));
    }, 120);
    return () => clearTimeout(timer);
  }, [query, open]);

  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return recent.map((h) => ({
        id: h.id,
        group: "recent" as const,
        title: h.title,
        detail: h.detail,
        href: h.href,
        icon: GROUPS.find((g) => g.key === "task")?.icon ?? Search,
      }));
    }
    const pages: Row[] = customer ? [] : [...mainNav, ...adminNav]
      .filter((i) => canSee(i, role) && !i.comingSoon && t(locale, i.label).toLowerCase().includes(q))
      .map((i) => ({ id: i.href, group: "page", title: t(locale, i.label), detail: null, href: i.href, icon: i.icon }));
    const found: Row[] = hits.map((h) => ({
      id: h.id,
      group: h.category,
      title: h.title,
      detail:
        h.category === "meeting" && h.at
          ? formatInTz(h.at, tz, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }, dateLocale(locale))
          : h.detail && h.category === "todo"
            ? t(locale, h.detail)
            : h.detail,
      href: h.href,
      url: h.url,
      icon: GROUPS.find((g) => g.key === h.category)?.icon ?? Search,
    }));
    return [...pages, ...found];
  }, [hits, query, role, locale, tz, customer, recent]);

  // Sorterat per kategori; tangentbordspilarna följer samma ordning
  const sections = useMemo(
    () => GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.key) })).filter((g) => g.rows.length > 0),
    [rows],
  );
  const flat = useMemo(() => sections.flatMap((s) => s.rows), [sections]);

  const current = Math.min(active, Math.max(flat.length - 1, 0));
  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function choose(row: Row | undefined) {
    if (!row) return;
    if (row.url) {
      window.open(row.url, "_blank", "noopener,noreferrer");
      return close();
    }
    // Anteckningar öppnas i panelen till höger, där du är
    if (row.group === "note") {
      openNote(row.id);
      return close();
    }
    if (!row.href) return;
    router.push(row.href);
    close();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length === 0) return;
      setActive((i) => (e.key === "ArrowDown" ? (Math.min(i, flat.length - 1) + 1) % flat.length : (Math.min(i, flat.length - 1) - 1 + flat.length) % flat.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(flat[current]);
    }
  }

  const hasQuery = query.trim().length > 0;

  return (
    <>
      {trigger ? (
        trigger(() => setOpen(true))
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t(locale, "Sök")}
          title={`${t(locale, "Sök")} (Ctrl/⌘ K)`}
          className="ml-auto rounded-md p-1.5 text-ink-2 hover:bg-nav-active/60 hover:text-ink"
        >
          <Search size={20} />
        </button>
      )}

      {open &&
        createPortal(
          <>
            <div className="fade-in fixed inset-0 z-[60] scrim-dim" onClick={close} aria-hidden />
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={t(locale, "Sök")}
              className="dialog fixed left-1/2 top-1/2 z-[70] flex max-h-[min(44rem,calc(100dvh-4rem))] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
            >
              <div className="flex items-center gap-4 border-b border-line px-8 transition-shadow focus-within:shadow-[inset_0_-2px_0_var(--color-primary)]">
                <Search size={22} className="shrink-0 text-muted" />
                <input
                  ref={input}
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setLoading(e.target.value.trim() !== "");
                    setActive(0);
                  }}
                  onKeyDown={onKeyDown}
                  maxLength={80}
                  placeholder={t(locale, "Sök efter ärenden, projekt, personer, anteckningar …")}
                  aria-label={t(locale, "Sök")}
                  role="combobox"
                  aria-expanded={flat.length > 0}
                  aria-controls="search-results"
                  aria-activedescendant={flat.length ? `search-row-${current}` : undefined}
                  className="min-w-0 flex-1 bg-transparent py-5 text-lg outline-none focus-visible:shadow-none! focus-visible:outline-none! placeholder:text-muted"
                />
                {loading && <span className="text-sm text-muted">{t(locale, "Söker …")}</span>}
                <button type="button" onClick={close} aria-label={t(locale, "Stäng")} className="rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
                  <X size={20} />
                </button>
              </div>

              <div ref={list} id="search-results" role="listbox" className="overflow-y-auto px-4 py-3">
                {!hasQuery && recent.length === 0 && <p className="px-3 py-12 text-center text-base text-muted">{t(locale, "Börja skriva för att söka i allt.")}</p>}
                {hasQuery && !loading && flat.length === 0 && (
                  <p className="px-3 py-12 text-center text-base text-muted">
                    {t(locale, "Inga träffar för")} ”{query.trim()}”
                  </p>
                )}

                {sections.map((s) => (
                  <div key={s.key} className="mb-1" role="group" aria-label={t(locale, s.label)}>
                    <p className="px-4 pb-1.5 pt-4 text-xs font-medium uppercase tracking-[0.12em] text-muted">{t(locale, s.label)}</p>
                    {s.rows.map((r) => {
                      const index = flat.indexOf(r);
                      const isActive = index === current;
                      const Icon = r.icon;
                      const clickable = Boolean(r.href || r.url);
                      return (
                        <div
                          key={`${r.group}-${r.id}`}
                          id={`search-row-${index}`}
                          data-index={index}
                          role="option"
                          aria-selected={isActive}
                          aria-disabled={!clickable}
                          onMouseMove={() => setActive(index)}
                          onClick={() => choose(r)}
                          className={`flex items-center gap-4 rounded-lg px-4 py-3 ${clickable ? "cursor-pointer" : "cursor-default"} ${isActive ? "bg-subtle" : ""}`}
                        >
                          <Icon size={20} strokeWidth={1.8} className={isActive ? "shrink-0 text-primary" : "shrink-0 text-muted"} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-base text-ink">{r.title}</span>
                            {r.detail && <span className="block truncate text-sm text-muted">{r.detail}</span>}
                          </span>
                          {r.url && <ExternalLink size={16} className="shrink-0 text-muted" />}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
