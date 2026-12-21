import { Suspense, type ReactNode } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { StatsSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { billingMonthOf, getStats, parseStatsParams } from "@/lib/data/stats";
import { getBillingStart, isBillingManager } from "@/lib/data/billing";
import { fmtHours } from "@/lib/format";
import { getLocale } from "@/lib/locale";
import { dateLocale, t } from "@/lib/i18n";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { isoWeekNumber } from "@/lib/week";
import { StatsToolbar } from "./StatsToolbar";
import { StatsRowItem } from "./StatsRowItem";
import { RollingNumber } from "@/components/RollingNumber";

export const metadata = { title: "Statistik & rapporter · Hilltop" };

export default function Page({ searchParams }: PageProps<"/statistik">) {
  return (
    <Suspense fallback={<div className="page"><StatsSkeleton /></div>}>
      <Stats searchParams={searchParams} />
    </Suspense>
  );
}

async function Stats({ searchParams }: Pick<PageProps<"/statistik">, "searchParams">) {
  const { redirectTo, page } = await StatsContent({ params: await searchParams });
  if (redirectTo) redirect(redirectTo);
  return page;
}

type Params = Record<string, string | string[] | undefined>;

/**
 * Statistik. Privat cache: kan förhämtas när man för musen över Statistik i menyn.
 * Omdirigeringen görs utanför cachen, så här lämnas bara adressen tillbaka.
 */
async function StatsContent({ params }: { params: Params }): Promise<{ redirectTo?: string; page?: ReactNode }> {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(async () => {
    const page = await renderStats(params);
    return page ? { page } : { redirectTo: "/" };
  });
}

async function renderStats(params: Params) {
  // Siffrorna hämtas samtidigt som behörigheten kontrolleras; de visas bara för admin och projektledare
  const tzToday = getTimeZone().then((tz) => todayDateInTz(tz));
  const numbers = tzToday.then((today) => {
    const { period } = parseStatsParams(params, today);
    return Promise.all([getStats(period, null, today), getBillingStart()]);
  });
  numbers.catch(() => {});
  const [profile, locale, today] = await Promise.all([getCurrentProfile(), getLocale(), tzToday]);
  if (!profile || !["admin", "projektledare"].includes(profile.role)) return null;
  const { period } = parseStatsParams(params, today);
  const [[rows, billingStart], canBill] = await Promise.all([numbers, isBillingManager(profile)]);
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
  const billable = rows.reduce((s, r) => s + r.billable, 0);
  const invoiced = rows.reduce((s, r) => s + r.invoiced, 0);
  const uninvoiced = rows.reduce((s, r) => s + r.uninvoiced, 0);
  // Fakturering finns i Hilltop från startdatumet – för perioder före det visas ingen fakturering
  const showBilling = period.to >= billingStart;
  const invoicedShare = invoiced + uninvoiced > 0 ? invoiced / (invoiced + uninvoiced) : 0;
  const pct = (n: number) => `${Math.round(n * 100)} %`;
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
            isCurrent={isCurrent}
          />
        }
      />
      <dl className={`mb-6 grid grid-cols-2 gap-2 lg:gap-3 ${showBilling ? "lg:grid-cols-4" : "lg:grid-cols-2"}`}>
        <KeyFigure label={t(locale, "Arbetat")} value={cell(worked)}>
          {worked > 0 && t(locale, "{pct} debiterbart", { pct: pct(billable / worked) })}
        </KeyFigure>
        <KeyFigure label={t(locale, "Intäkt")} value={money(amount)} />
        {showBilling && (
          <>
            <KeyFigure label={t(locale, "Fakturerat")} value={money(invoiced)}>
              {invoiced + uninvoiced > 0 && (
                <span className="flex items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-subtle" aria-hidden>
                    <span className="bar-grow block h-full rounded-full bg-leaf-700" style={{ width: pct(invoicedShare).replace(" ", "") }} />
                  </span>
                  <span className="tabular-nums">{pct(invoicedShare)}</span>
                </span>
              )}
            </KeyFigure>
            {/* Kortet leder till månadens fakturering (för den som får fakturera) */}
            <KeyFigure label={t(locale, "Ej fakturerat")} value={money(uninvoiced)} href={canBill && uninvoiced > 0 ? `/fakturering?manad=${billingMonthOf(period)}` : undefined} />
          </>
        )}
      </dl>
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-[13px] sm:text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th scope="col" className="px-3 py-3 sm:px-5 font-medium">{t(locale, "Kund")}</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell sm:px-5">{t(locale, "Planerat")}</th>
              <th scope="col" className="px-3 py-3 sm:px-5 text-right font-medium">{t(locale, "Arbetstimmar")}</th>
              <th scope="col" className="px-3 py-3 sm:px-5 text-right font-medium">{t(locale, "Intäkt")}</th>
              {showBilling && <th scope="col" className="hidden px-3 py-3 text-right font-medium md:table-cell sm:px-5">{t(locale, "Fakturerat")}</th>}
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
                invoiced={
                  showBilling
                    ? { amount: money(r.invoiced), left: r.uninvoiced >= 1 ? t(locale, "{amount} kvar", { amount: money(r.uninvoiced) }) : null }
                    : null
                }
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
                <td colSpan={showBilling ? 5 : 4} className="px-3 py-4 sm:px-5">
                  <EmptyState center className="border-0" action={{ label: t(locale, "Gå till Kunder"), href: "/kunder" }}>
                    {t(locale, "Inga projekt än.")}
                  </EmptyState>
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-line-strong bg-subtle">
              <th scope="row" className="px-3 py-4 sm:px-5 text-left text-base font-medium">{t(locale, "Totalt")}</th>
              <td className="hidden px-3 py-4 text-right text-base font-medium tabular-nums sm:table-cell sm:px-5 sm:text-lg">{cell(planned)}</td>
              <td className="px-3 py-4 sm:px-5 text-right text-base font-medium tabular-nums sm:text-lg">{cell(worked)}</td>
              <td className="px-3 py-4 sm:px-5 text-right text-base font-medium tabular-nums sm:text-lg">{money(amount)}</td>
              {showBilling && <td className="hidden px-3 py-4 text-right text-base font-medium tabular-nums md:table-cell sm:px-5 sm:text-lg">{money(invoiced)}</td>}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/** Nyckeltal överst: rubrik, värde och en rad under (andel, stapel eller länk). */
function KeyFigure({ label, value, href, children }: { label: string; value: string; href?: string; children?: React.ReactNode }) {
  const card = "flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3 sm:p-4";
  const body = (
    <>
      <dt className="text-sm text-ink-2">{label}</dt>
      <dd className="truncate font-display text-lg font-medium tabular-nums tracking-tight sm:text-xl"><RollingNumber value={value} /></dd>
      {children && <dd className="text-xs text-muted">{children}</dd>}
    </>
  );
  if (!href) return <div className={card}>{body}</div>;
  return (
    <Link href={href} className={`${card} transition-colors hover:border-line-strong`}>
      {body}
    </Link>
  );
}
