"use client";

import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { LinkSpinner } from "@/components/Spinner";

const navBtn = "rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink";

/** Förra veckan / denna vecka / nästa vecka. */
export function WeekNav({ prev, next, isCurrentWeek }: { prev: string; next: string; isCurrentWeek: boolean }) {
  return (
    <>
      <Link href={`/tidrapportering?vecka=${prev}`} aria-label="Förra veckan" title="Förra veckan" className={navBtn}>
        <LinkSpinner>
          <ChevronLeft size={16} />
        </LinkSpinner>
      </Link>
      <Link href="/tidrapportering" aria-label="Denna vecka" title="Denna vecka" aria-current={isCurrentWeek ? "date" : undefined} className={navBtn}>
        <LinkSpinner>
          <CalendarDays size={16} />
        </LinkSpinner>
      </Link>
      <Link href={`/tidrapportering?vecka=${next}`} aria-label="Nästa vecka" title="Nästa vecka" className={navBtn}>
        <LinkSpinner>
          <ChevronRight size={16} />
        </LinkSpinner>
      </Link>
    </>
  );
}
