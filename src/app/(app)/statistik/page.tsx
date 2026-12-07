import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { GridSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getPeople } from "@/lib/data/people";
import { getStats, parseStatsParams } from "@/lib/data/stats";
import { fmtHours } from "@/lib/format";
import { getLocale } from "@/lib/locale";
import { t } from "@/lib/i18n";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { isoWeekNumber } from "@/lib/week";
import { StatsToolbar } from "./StatsToolbar";

export const metadata = { title: "Statistik & rapporter · Hilltop" };

export default function Page({ searchParams }: PageProps<"/statistik">) {
  return (
    <Suspense fallback={<div className="page"><GridSkeleton /></div>}>
      <Stats searchParams={searchParams} />
    </Suspense>
  );
}

async function Stats({ searchParams }: Pick<PageProps<"/statistik">, "searchParams">) {
  await connection();
  const profile = await getCurrentProfile();
  if (!profile || !["admin", "projektledare", "ekonomi"].includes(profile.role)) redirect("/");
  const locale = await getLocale();
  const today = todayDateInTz(await getTimeZone());
  const { period, person } = parseStatsParams(await searchParams, today);
  const [rows, people] = await Promise.all([getStats(period, person, today), getPeople()]);
  rows.sort((a, b) => a.name.localeCompare(b.name, "sv"));

  const from = new Date(`${period.from}T12:00`);
  const loc = locale === "en" ? "en-GB" : "sv-SE";
  const title =
    period.view === "vecka"
      ? `${t(locale, "Vecka")} ${isoWeekNumber(from)}`
      : from.toLocaleDateString(loc, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase());
  const eyebrow = `${from.toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${new Date(`${period.to}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" })}`;
  const isCurrent = today >= from && today <= new Date(`${period.to}T12:00`);
  const planned = rows.reduce((s, r) => s + r.planned, 0);
  const worked = rows.reduce((s, r) => s + r.worked, 0);
  const cell = (h: number) => fmtHours(Math.round(h * 100) / 100).replace("–", "0 h");

  return (
    <div className="page">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        actions={
          <StatsToolbar
            locale={locale}
            view={period.view}
            anchor={period.from}
            prev={period.prev}
            next={period.next}
            person={person ?? ""}
            people={people.map((p) => ({ id: p.id, name: p.full_name ?? p.email ?? "Namnlös" }))}
            isCurrent={isCurrent}
          />
        }
      />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="px-5 py-3 font-medium">{t(locale, "Projekt")}</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">{t(locale, "Planerat")}</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">{t(locale, "Arbetstimmar")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <td className="px-5 py-3">
                  {r.name}
                  {r.code && <span className="ml-2 text-xs text-muted">{r.code}</span>}
                </td>
                <td className="px-5 py-3 text-right tabular-nums text-ink-2">{cell(r.planned)}</td>
                <td className="px-5 py-3 text-right tabular-nums">{cell(r.worked)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={3} className="px-5 py-8 text-center text-muted">{t(locale, "Inga projekt än.")}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong bg-subtle">
              <th scope="row" className="px-5 py-4 text-left text-base font-medium">{t(locale, "Totalt")}</th>
              <td className="px-5 py-4 text-right text-lg font-medium tabular-nums">{cell(planned)}</td>
              <td className="px-5 py-4 text-right text-lg font-medium tabular-nums">{cell(worked)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
