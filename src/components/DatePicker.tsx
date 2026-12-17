"use client";

import { returnFocusTo } from "@/lib/hooks/useFocusTrap";
import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { holidayName } from "@/lib/holidays";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/**
 * Datumväljare med stor kalender. Röda dagar syns i rött och namnges när man pekar på dem,
 * helger är nedtonade. `rangeFrom` färglägger perioden från ett tidigare datum (till-datum).
 */
export function DatePicker({
  label,
  value,
  onChange,
  todayISO,
  min,
  rangeFrom,
  align = "left",
  variant = "field",
}: {
  label: string;
  value: string;
  onChange: (iso: string) => void;
  todayISO: string;
  min?: string;
  rangeFrom?: string;
  align?: "left" | "right";
  /** "text": en diskret rad i löptext ("{label} 1 dec. 2026 ✎") i stället för ett fält med rubrik */
  variant?: "field" | "text";
}) {
  const tr = useT();
  const locale = useLocale();
  const loc = dateLocale(locale);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ y: Number(value.slice(0, 4)), m: Number(value.slice(5, 7)) - 1 });
  const [hover, setHover] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const el = root.current;
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      returnFocusTo(el);
    };
  }, [open]);

  const toggle = () => {
    if (!open) setView({ y: Number(value.slice(0, 4)), m: Number(value.slice(5, 7)) - 1 });
    setOpen(!open);
  };
  const shift = (delta: number) => setView(({ y, m }) => {
    const d = new Date(Date.UTC(y, m + delta, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });

  // Rutnät: måndag först
  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => iso(view.y, view.m, i + 1))];
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(loc, { weekday: "short", timeZone: "UTC" }).replace(".", ""));
  const monthTitle = first.toLocaleDateString(loc, { month: "long", year: "numeric", timeZone: "UTC" });
  const fmt = (s: string) => new Date(`${s}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });

  const monthHolidays = cells.filter((c): c is string => !!c && !!holidayName(c));
  const info = hover ?? value;
  const infoName = holidayName(info);

  return (
    <div ref={root} className={variant === "text" ? "relative inline-block" : "relative"}>
      {variant === "text" ? (
        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={toggle}
          className={`inline-flex items-center gap-1 rounded outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-primary ${open ? "text-ink" : ""}`}
        >
          {label} {fmt(value)}
          <Pencil size={12} aria-hidden />
        </button>
      ) : (
        <>
          <span id={`${id}-l`} className="block text-xs text-ink-2">{label}</span>
          <button
            type="button"
            aria-labelledby={`${id}-l ${id}-v`}
            aria-expanded={open}
            aria-haspopup="dialog"
            onClick={toggle}
            className={`mt-1 flex w-full items-center gap-2 rounded-lg border bg-surface px-3 py-2 text-left outline-none hover:bg-subtle focus-visible:border-primary ${open ? "border-primary" : "border-line"}`}
          >
            <CalendarDays size={16} className="shrink-0 text-muted" aria-hidden />
            <span id={`${id}-v`} className={`truncate ${holidayName(value) ? "text-epic-red-fg" : ""}`}>{fmt(value)}</span>
          </button>
        </>
      )}

      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={`absolute top-full z-30 mt-2 w-[21rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-4 shadow-lg ${align === "right" ? "right-0" : "left-0"}`}
        >
          <div className="mb-3 flex items-center">
            <button type="button" onClick={() => shift(-1)} aria-label={tr("Föregående månad")} className="rounded-md p-1.5 text-ink-2 hover:bg-subtle hover:text-ink">
              <ChevronLeft size={18} />
            </button>
            <p className="flex-1 text-center text-sm font-medium capitalize" aria-live="polite">{monthTitle}</p>
            <button type="button" onClick={() => shift(1)} aria-label={tr("Nästa månad")} className="rounded-md p-1.5 text-ink-2 hover:bg-subtle hover:text-ink">
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-y-1 text-center">
            {weekdays.map((w, i) => (
              <span key={w} className={`pb-1 text-xs capitalize ${i > 4 ? "text-epic-red-fg/70" : "text-muted"}`}>{w}</span>
            ))}
            {cells.map((c, i) => {
              if (!c) return <span key={`e${i}`} />;
              const name = holidayName(c);
              const dow = (lead + Number(c.slice(8))  - 1) % 7;
              const weekend = dow > 4;
              const selected = c === value;
              const disabled = !!min && c < min;
              const inRange = !!rangeFrom && c > rangeFrom && c < value;
              const isStart = !!rangeFrom && c === rangeFrom && rangeFrom !== value;
              const red = !!name || weekend;
              return (
                <button
                  key={c}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  aria-label={name ? `${fmt(c)} – ${tr(name)}` : fmt(c)}
                  onMouseEnter={() => setHover(c)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(c)}
                  onBlur={() => setHover(null)}
                  onClick={() => {
                    onChange(c);
                    setOpen(false);
                  }}
                  className={`relative mx-auto flex h-10 w-10 items-center justify-center rounded-lg text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-30 ${
                    selected
                      ? "bg-primary font-medium text-on-primary"
                      : isStart
                        ? "bg-primary-200 font-medium text-ink"
                        : inRange
                          ? "bg-primary-soft hover:bg-primary-200"
                          : "hover:bg-subtle"
                  } ${!selected && red ? (name ? "font-medium text-epic-red-fg" : "text-epic-red-fg/70") : ""} ${c === todayISO && !selected ? "ring-1 ring-inset ring-primary" : ""}`}
                >
                  {Number(c.slice(8))}
                  {name && <span aria-hidden className={`absolute bottom-1 h-1 w-1 rounded-full ${selected ? "bg-on-primary" : "bg-epic-red-dot"}`} />}
                </button>
              );
            })}
          </div>

          <div className="mt-3 min-h-10 border-t border-line pt-3 text-sm">
            {infoName ? (
              <p className="flex items-center gap-2 text-epic-red-fg">
                <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-epic-red-dot" />
                <span className="font-medium">{tr(infoName)}</span>
                <span className="text-muted">· {tr("röd dag")}</span>
              </p>
            ) : monthHolidays.length > 0 ? (
              <ul className="space-y-1 text-xs text-ink-2">
                {monthHolidays.map((h) => (
                  <li key={h} className="flex items-center gap-2">
                    <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-epic-red-dot" />
                    <span className="tabular-nums text-muted">{Number(h.slice(8))}</span>
                    {tr(holidayName(h)!)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">{tr("Inga röda dagar den här månaden")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
