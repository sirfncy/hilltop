"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, Download, Users } from "lucide-react";
import { LinkSpinner } from "@/components/Spinner";
import { FilterMenu } from "@/components/FilterMenu";
import { t, type Locale } from "@/lib/i18n";

type Props = {
  locale: Locale;
  view: "vecka" | "manad";
  anchor: string;
  prev: string;
  next: string;
  person: string;
  people: { id: string; name: string }[];
  isCurrent: boolean;
};

const navBtn = "rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink";

export function StatsToolbar({ locale, view, anchor, prev, next, person, people, isCurrent }: Props) {
  const router = useRouter();
  const href = (o: { vy?: string; d?: string; person?: string }) => {
    const p = new URLSearchParams();
    const vy = o.vy ?? view;
    const pid = o.person ?? person;
    if (vy !== "vecka") p.set("vy", vy);
    if (o.d) p.set("d", o.d);
    if (pid) p.set("person", pid);
    const s = p.toString();
    return `/statistik${s ? `?${s}` : ""}`;
  };
  const exportParams = new URLSearchParams({ vy: view, d: anchor });
  if (person) exportParams.set("person", person);
  const seg = (active: boolean) => `rounded px-2.5 py-1 text-sm ${active ? "bg-subtle text-ink" : "text-muted hover:text-ink"}`;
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
      <div role="group" aria-label={t(locale, "Period")} className="ml-1 inline-flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5">
        <Link href={href({ vy: "vecka", d: anchor })} aria-current={view === "vecka" ? "page" : undefined} className={seg(view === "vecka")}>
          <LinkSpinner size={13}>{t(locale, "Vecka")}</LinkSpinner>
        </Link>
        <Link href={href({ vy: "manad", d: anchor })} aria-current={view === "manad" ? "page" : undefined} className={seg(view === "manad")}>
          <LinkSpinner size={13}>{t(locale, "Månad")}</LinkSpinner>
        </Link>
      </div>
      <FilterMenu
        label={t(locale, "Medarbetare")}
        icon={<Users size={14} className="shrink-0" />}
        allLabel={t(locale, "Alla medarbetare")}
        searchPlaceholder={t(locale, "Sök person…")}
        value={person}
        options={people.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(id) => router.push(href({ person: id, d: anchor === "" ? "" : anchor }))}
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
