"use client";

import Link, { useLinkStatus } from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

const navBtn = "rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink";

/** Ikonen byts mot en snurra medan veckan laddas. `data-week-loading` tonar ned sidans innehåll (se page.tsx). */
function Icon({ children }: { children: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 size={16} className="animate-spin text-primary" data-week-loading /> : <>{children}</>;
}

/** Förra veckan / denna vecka / nästa vecka. */
export function WeekNav({ prev, next, isCurrentWeek }: { prev: string; next: string; isCurrentWeek: boolean }) {
  return (
    <>
      <Link href={`/tidrapportering?vecka=${prev}`} aria-label="Förra veckan" title="Förra veckan" className={navBtn}>
        <Icon>
          <ChevronLeft size={16} />
        </Icon>
      </Link>
      <Link href="/tidrapportering" aria-label="Denna vecka" title="Denna vecka" aria-current={isCurrentWeek ? "date" : undefined} className={navBtn}>
        <Icon>
          <CalendarDays size={16} />
        </Icon>
      </Link>
      <Link href={`/tidrapportering?vecka=${next}`} aria-label="Nästa vecka" title="Nästa vecka" className={navBtn}>
        <Icon>
          <ChevronRight size={16} />
        </Icon>
      </Link>
    </>
  );
}
