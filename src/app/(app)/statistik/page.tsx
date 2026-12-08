import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { StatsSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getPeople } from "@/lib/data/people";
import { getRevenue, getStats, parseStatsParams } from "@/lib/data/stats";
import { fmtHours } from "@/lib/format";
import { getLocale } from "@/lib/locale";
import { dateLocale, t } from "@/lib/i18n";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { isoWeekNumber } from "@/lib/week";
import { Segmented } from "@/components/Segmented";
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
  const { period, person, tab } = parseStatsParams(await searchParams, today);
  const [rows, revenue, people] = await Promise.all([
    tab === "timmar" ? getStats(period, person, today) : Promise.resolve([]),
    tab === "intakter" ? getRevenue(period, person) : Promise.resolve([]),
    getPeople(),
  ]);
  rows.sort((a, b) => a.name.localeCompare(b.name, "sv"));
  revenue.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "sv"));
  const money = (n: number) => new Intl.NumberFormat(dateLocale(locale), { style: "currency", currency: "SEK", maximumFractionDigits: 0 }).format(n);
  const tabHref = (fl: string) => {
    const q = new URLSearchParams();
    if (period.view !== "vecka") q.set("vy", period.view);
    q.set("d", period.from);
    if (person) q.set("person", person);
    if (fl !== "timmar") q.set("fl", fl);
    return `/statistik?${q}`;
  };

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
            tab={tab}
          />
        }
      />
      <Segmented
        label={t(locale, "Statistik")}
        className="mb-4"
        value={tab}
        options={[
          { value: "timmar", label: t(locale, "Timmar"), href: tabHref("timmar") },
          { value: "intakter", label: t(locale, "Intäkter"), href: tabHref("intakter") },
        ]}
      />
      {tab === "intakter" ? (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="px-5 py-3 font-medium">{t(locale, "Projekt")}</th>
                <th scope="col" className="px-5 py-3 text-right font-medium">{t(locale, "Debiterbara timmar")}</th>
                <th scope="col" className="px-5 py-3 text-right font-medium">{t(locale, "Timpris")}</th>
                <th scope="col" className="px-5 py-3 text-right font-medium">{t(locale, "Intäkt")}</th>
              </tr>
            </thead>
            <tbody>
              {revenue.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="px-5 py-3">
                    <span className="pl-[18px]">{r.name}</span>
                    {r.code && <span className="ml-2 text-xs text-muted">{r.code}</span>}
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums text-ink-2">{cell(r.hours)}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-ink-2">{r.rate == null ? <span className="text-muted">{t(locale, "Saknas")}</span> : money(r.rate)}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{money(r.amount)}</td>
                </tr>
              ))}
              {revenue.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-muted">{t(locale, "Ingen debiterbar tid under perioden.")}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong bg-subtle">
                <th scope="row" className="px-5 py-4 text-left text-base font-medium">{t(locale, "Totalt")}</th>
                <td className="px-5 py-4 text-right text-lg font-medium tabular-nums">{cell(revenue.reduce((s, r) => s + r.hours, 0))}</td>
                <td className="px-5 py-4" />
                <td className="px-5 py-4 text-right text-lg font-medium tabular-nums">{money(revenue.reduce((s, r) => s + r.amount, 0))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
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
              <StatsRowItem key={r.id} row={r} planned={cell(r.planned)} worked={cell(r.worked)} subs={r.subs.map((x) => ({ id: x.id, name: t(locale, x.name), worked: cell(x.worked) }))} showLabel={t(locale, "Visa delprojekt")} hideLabel={t(locale, "Dölj delprojekt")} />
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
      )}
    </div>
  );
}
