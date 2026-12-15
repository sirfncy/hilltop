import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { BillingSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getBillingOverview, getBillingStart, getInvoices, isBillingManager } from "@/lib/data/billing";
import { getLocale, getT } from "@/lib/locale";
import { dateLocale } from "@/lib/i18n";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { BILLING_STEPS, isMonth, monthRange, previousMonth, shiftMonth, type BillingStep } from "@/lib/billing";
import { BillingSteps, MonthNav } from "./BillingSteps";
import { ReadyList } from "./ReadyList";
import { InvoiceList } from "./InvoiceList";

export const metadata = { title: "Fakturering · Hilltop" };

export default function Page({ searchParams }: PageProps<"/fakturering">) {
  return (
    <Suspense fallback={<div className="page"><BillingSkeleton /></div>}>
      <Billing searchParams={searchParams} />
    </Suspense>
  );
}

async function Billing({ searchParams }: Pick<PageProps<"/fakturering">, "searchParams">) {
  await connection();
  const profile = await getCurrentProfile();
  if (!(await isBillingManager(profile))) redirect("/");
  const [sp, tz, locale, tr] = await Promise.all([searchParams, getTimeZone(), getLocale(), getT()]);
  const today = todayInTz(tz);
  const month = isMonth(sp.manad) ? sp.manad : previousMonth(today);
  const step: BillingStep = BILLING_STEPS.find((s) => s === sp.steg) ?? "underlag";
  const { from, to } = monthRange(month);

  const [customers, invoices, billingStart] = await Promise.all([getBillingOverview(to), getInvoices(), getBillingStart()]);
  const ready = customers.filter((c) => !c.draft_id && c.ready_hours > 0);
  const drafts = invoices.filter((i) => i.status === "utkast");
  const approved = invoices.filter((i) => i.status === "klar");
  // Skickade visas för vald månad (fakturans period), så att varje månads omgång går att följa till slutet
  const sent = invoices.filter((i) => (i.status === "skickad" || i.status === "betald") && i.period_end && i.period_end >= from && i.period_end <= to);
  const sum = (xs: { amount?: number; ready_amount?: number }[]) => xs.reduce((s, x) => s + (x.amount ?? x.ready_amount ?? 0), 0);

  const loc = dateLocale(locale);
  const title = new Date(`${from}T12:00`).toLocaleDateString(loc, { month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase());
  const href = (o: { manad?: string; steg?: BillingStep }) => {
    const p = new URLSearchParams();
    p.set("manad", o.manad ?? month);
    const s = o.steg ?? step;
    if (s !== "underlag") p.set("steg", s);
    return `/fakturering?${p}`;
  };
  const isAdmin = profile?.role === "admin";

  return (
    <div className="page">
      <PageHeader
        eyebrow={tr("Fakturering")}
        title={title}
        actions={
          <MonthNav
            prev={href({ manad: shiftMonth(month, -1) })}
            next={href({ manad: shiftMonth(month, 1) })}
            current={href({ manad: previousMonth(today) })}
            isCurrent={month === previousMonth(today)}
          />
        }
      />

      <BillingSteps
        current={step}
        steps={[
          { key: "underlag", href: href({ steg: "underlag" }), count: ready.length, amount: sum(ready), unit: "kunder" },
          { key: "granska", href: href({ steg: "granska" }), count: drafts.length, amount: sum(drafts), unit: "utkast" },
          { key: "godkanda", href: href({ steg: "godkanda" }), count: approved.length, amount: sum(approved), unit: "fakturor" },
          { key: "skickade", href: href({ steg: "skickade" }), count: sent.length, amount: sum(sent), unit: "fakturor" },
        ]}
      />

      <div className="mt-8">
        {step === "underlag" && (
          <ReadyList customers={customers} month={month} periodEnd={to} billingStart={billingStart} isAdmin={isAdmin} todayISO={today} reviewHref={href({ steg: "granska" })} />
        )}
        {step === "granska" && <InvoiceList mode="granska" invoices={drafts} isAdmin={isAdmin} emptyHref={href({ steg: "underlag" })} />}
        {step === "godkanda" && <InvoiceList mode="godkanda" invoices={approved} isAdmin={isAdmin} emptyHref={href({ steg: "granska" })} />}
        {step === "skickade" && <InvoiceList mode="skickade" invoices={sent} isAdmin={isAdmin} emptyHref={href({ steg: "godkanda" })} />}
      </div>
    </div>
  );
}
