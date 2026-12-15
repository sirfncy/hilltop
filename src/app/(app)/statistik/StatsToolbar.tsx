"use client";

import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { LinkSpinner } from "@/components/Spinner";
import { Segmented } from "@/components/Segmented";
import { t, type Locale } from "@/lib/i18n";

type Props = {
  locale: Locale;
  view: "vecka" | "manad";
  anchor: string;
  prev: string;
  next: string;
  isCurrent: boolean;
};

const navBtn = "inline-grid size-[34px] shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink";

export function StatsToolbar({ locale, view, anchor, prev, next, isCurrent }: Props) {
  const href = (o: { vy?: string; d?: string }) => {
    const p = new URLSearchParams();
    const vy = o.vy ?? view;
    if (vy !== "vecka") p.set("vy", vy);
    if (o.d) p.set("d", o.d);
    const s = p.toString();
    return `/statistik${s ? `?${s}` : ""}`;
  };
  const exportParams = new URLSearchParams({ vy: view, d: anchor });
  const prevLabel = t(locale, view === "vecka" ? "Förra veckan" : "Förra månaden");
  const nextLabel = t(locale, view === "vecka" ? "Nästa vecka" : "Nästa månad");

  return (
    <>
      <Link href={href({ d: prev })} aria-label={prevLabel} title={prevLabel} className={navBtn}>
        <LinkSpinner>
          <ChevronLeft size={16} />
        </LinkSpinner>
      </Link>
      <Link href={href({ d: "" })} aria-label={t(locale, "Idag")} title={t(locale, "Idag")} aria-current={isCurrent ? "date" : undefined} className={navBtn}>
        <LinkSpinner>
          <CalendarDays size={16} />
        </LinkSpinner>
      </Link>
      <Link href={href({ d: next })} aria-label={nextLabel} title={nextLabel} className={navBtn}>
        <LinkSpinner>
          <ChevronRight size={16} />
        </LinkSpinner>
      </Link>
      <Segmented
        label={t(locale, "Period")}
        size="sm"
        className="ml-1"
        value={view}
        options={[
          { value: "vecka", label: t(locale, "Vecka"), href: href({ vy: "vecka", d: anchor }) },
          { value: "manad", label: t(locale, "Månad"), href: href({ vy: "manad", d: anchor }) },
        ]}
      />
      <a
        href={`/statistik/export?${exportParams}`}
        className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Download size={14} />
        {t(locale, "Exportera CSV")}
      </a>
    </>
  );
}
