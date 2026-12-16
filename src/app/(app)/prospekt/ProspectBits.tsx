"use client";

import { useRef, useState } from "react";
import { CalendarClock, Check, ChevronDown } from "lucide-react";
import { useClickOutside } from "@/components/TaskBits";
import { useLocale, useT } from "@/components/LocaleProvider";
import { dateLocale } from "@/lib/i18n";
import { PROSPECT_STATUSES, STATUS_OF, type ProspectStatus } from "@/lib/prospects";

/** Status som rund tagg med prick – samma form som ärendenas status. Klick öppnar listan. */
export function StatusPicker({
  value,
  onChange,
  size = "md",
}: {
  value: ProspectStatus;
  onChange: (s: ProspectStatus) => void;
  size?: "sm" | "md";
}) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useClickOutside(root, open, () => setOpen(false));
  const s = STATUS_OF[value];
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={tr("Status: {name}. Byt status", { name: tr(s.label) })}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium transition-shadow hover:shadow-sm ${s.tag} ${
          size === "sm" ? "h-6 px-2 text-[11px]" : "h-7 px-3 text-xs"
        }`}
      >
        <span className={`size-2 shrink-0 rounded-full ${s.dot}`} aria-hidden />
        {tr(s.label)}
        <ChevronDown size={12} className="opacity-60" aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-label={tr("Välj status")} className="absolute left-0 z-30 mt-1 w-48 rounded-lg border border-line bg-surface p-1 shadow-lg">
          {PROSPECT_STATUSES.map((o) => (
            <li key={o.key} role="option" aria-selected={o.key === value}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (o.key !== value) onChange(o.key);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-subtle"
              >
                <span className={`size-2 shrink-0 rounded-full ${o.dot}`} aria-hidden />
                <span className="flex-1">{tr(o.label)}</span>
                {o.key === value && <Check size={14} className="text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StatusDot({ status }: { status: ProspectStatus }) {
  return <span className={`size-2 shrink-0 rounded-full ${STATUS_OF[status].dot}`} aria-hidden />;
}

/** "Idag", "Imorgon", "Igår" eller "18 dec" */
export function useDayLabel() {
  const tr = useT();
  const locale = dateLocale(useLocale());
  return (date: string, today: string) => {
    const diff = Math.round((Date.parse(date + "T00:00Z") - Date.parse(today + "T00:00Z")) / 86_400_000);
    if (diff === 0) return tr("Idag");
    if (diff === 1) return tr("Imorgon");
    if (diff === -1) return tr("Igår");
    return new Date(date + "T00:00").toLocaleDateString(locale, { day: "numeric", month: "short" });
  };
}

/** Datum för nästa uppföljning. Rött när det har passerat, primärfärg idag. */
export function FollowUpChip({ date, today }: { date: string; today: string }) {
  const tr = useT();
  const label = useDayLabel();
  const tone = date < today ? "text-alert" : date === today ? "font-medium text-primary" : "text-muted";
  return (
    <span className={`inline-flex items-center gap-1 ${tone}`} title={date < today ? tr("Uppföljningen har passerat") : tr("Följ upp")}>
      <CalendarClock size={12} aria-hidden />
      {label(date, today)}
    </span>
  );
}
