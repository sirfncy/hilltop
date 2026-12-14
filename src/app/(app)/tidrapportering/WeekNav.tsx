"use client";

import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { LinkSpinner } from "@/components/Spinner";
import { useT } from "@/components/LocaleProvider";

const navBtn = "inline-grid size-[34px] shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink";

/** Förra veckan / denna vecka / nästa vecka. */
export function WeekNav({ prev, next, isCurrentWeek }: { prev: string; next: string; isCurrentWeek: boolean }) {
  const tr = useT();
  return (
    <>
      <Link href={`/tidrapportering?vecka=${prev}`} aria-label={tr("Förra veckan")} title={tr("Förra veckan")} className={navBtn}>
        <LinkSpinner>
          <ChevronLeft size={16} />
        </LinkSpinner>
      </Link>
      <Link href="/tidrapportering" aria-label={tr("Denna vecka")} title={tr("Denna vecka")} aria-current={isCurrentWeek ? "date" : undefined} className={navBtn}>
        <LinkSpinner>
          <CalendarDays size={16} />
        </LinkSpinner>
      </Link>
      <Link href={`/tidrapportering?vecka=${next}`} aria-label={tr("Nästa vecka")} title={tr("Nästa vecka")} className={navBtn}>
        <LinkSpinner>
          <ChevronRight size={16} />
        </LinkSpinner>
      </Link>
    </>
  );
}
