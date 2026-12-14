import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { StatsSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getPeople } from "@/lib/data/people";
import { getStats, parseStatsParams } from "@/lib/data/stats";
import { fmtHours } from "@/lib/format";
import { getLocale } from "@/lib/locale";
import { dateLocale, t } from "@/lib/i18n";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { isoWeekNumber } from "@/lib/week";
import { StatsToolbar } from "./StatsToolbar";
import { StatsRowItem } from "./StatsRowItem";

export const metadata = { title: "Statistik & rapporter · Hilltop" };

export default function Page({ searchParams }: PageProps<"/statistik">) {
  return (
    <Suspense fallback={<div className="page"><StatsSkeleton /></div>}>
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
  const money = (n: number) => new Intl.NumberFormat(dateLocale(locale), { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);
  const from = new Date(`${period.from}T12:00`);
  const loc = dateLocale(locale);
  const title =
    period.view === "vecka"
      ? t(locale, "Vecka {n}", { n: isoWeekNumber(from) })
      : from.toLocaleDateString(loc, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase());
  const eyebrow = `${from.toLocaleDateString(loc, { day: "numeric", month: "short" })} – ${new Date(`${period.to}T12:00`).toLocaleDateString(loc, { day: "numeric", month: "short" })}`;
  const isCurrent = today >= from && today <= new Date(`${period.to}T12:00`);
  const planned = rows.reduce((s, r) => s + r.planned, 0);
  const worked = rows.reduce((s, r) => s + r.worked, 0);
  const amount = rows.reduce((s, r) => s + r.amount, 0);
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
            people={people.map((p) => ({ id: p.id, name: p.full_name ?? p.email ?? t(locale, "Namnlös") }))}
            isCurrent={isCurrent}
          />
        }
      />
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-[13px] sm:text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="px-3 py-3 sm:px-5 font-medium">{t(locale, "Kund")}</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell sm:px-5">{t(locale, "Planerat")}</th>
              <th scope="col" className="px-3 py-3 sm:px-5 text-right font-medium">{t(locale, "Arbetstimmar")}</th>
              <th scope="col" className="px-3 py-3 sm:px-5 text-right font-medium">{t(locale, "Intäkt")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <StatsRowItem
                key={r.id}
                row={r}
                planned={cell(r.planned)}
                worked={cell(r.worked)}
                amount={money(r.amount)}
                subs={r.subs.map((x) => ({
                  id: x.id,
                  name: t(locale, x.name),
                  worked: cell(x.worked),
                  budget: x.budget ? { label: t(locale, "{spent} av {budget} budget", { spent: money(x.budget.spent), budget: money(x.budget.amount) }), overBudget: x.budget.spent > x.budget.amount } : null,
                }))}
                showLabel={t(locale, "Visa delprojekt")}
                hideLabel={t(locale, "Dölj delprojekt")}
                budget={(() => {
                  const over = r.subs.filter((x) => x.budget && x.budget.spent > x.budget.amount).length;
                  return over ? { label: t(locale, "{n} projekt över budget", { n: over }), overBudget: true } : null;
                })()}
              />
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-8 sm:px-5 text-center text-muted">{t(locale, "Inga projekt än.")}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong bg-subtle">
              <th scope="row" className="px-3 py-4 sm:px-5 text-left text-base font-medium">{t(locale, "Totalt")}</th>
              <td className="hidden px-3 py-4 text-right text-base font-medium tabular-nums sm:table-cell sm:px-5 sm:text-lg">{cell(planned)}</td>
              <td className="px-3 py-4 sm:px-5 text-right text-base font-medium tabular-nums sm:text-lg">{cell(worked)}</td>
              <td className="px-3 py-4 sm:px-5 text-right text-base font-medium tabular-nums sm:text-lg">{money(amount)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
