import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { BillingSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getBillingOverview, getBillingStart, getFortnoxInfo, getInvoiceIndex, getInvoices, isBillingManager } from "@/lib/data/billing";
import { Notice } from "@/components/Notice";
import { getLocale, getT } from "@/lib/locale";
import { dateLocale } from "@/lib/i18n";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { BILLING_STEPS, fortnoxReady, previousInvoices, isMonth, monthRange, previousMonth, shiftMonth, type BillingStep } from "@/lib/billing";
import { BillingFlow, MonthNav } from "./BillingSteps";
import { ReadyList } from "./ReadyList";
import { InvoiceList } from "./InvoiceList";
import { FortnoxButton } from "./Fortnox";

export const metadata = { title: "Fakturering · Hilltop" };

/** Tillbaka från Fortnox (?fortnox=…) */
const FORTNOX_MESSAGES: Record<string, { text: string; ok?: boolean }> = {
  kopplad: { text: "Fortnox är kopplat. Godkända fakturor kan nu skickas direkt dit.", ok: true },
  avbrutet: { text: "Kopplingen till Fortnox avbröts. Inget har sparats." },
  licens: { text: "Företaget saknar licens i Fortnox för kopplingen (fakturering eller integrationen). Kontakta Fortnox." },
  behorighet: { text: "Bara admin kan koppla Fortnox." },
  "saknar-nycklar": { text: "Fortnox är inte uppsatt än (nycklar saknas i miljövariablerna)." },
  fel: { text: "Något gick fel vid kopplingen till Fortnox. Försök igen." },
};

export default function Page({ searchParams }: PageProps<"/fakturering">) {
  return (
    <Suspense fallback={<div className="page"><BillingSkeleton /></div>}>
      <Billing searchParams={searchParams} />
    </Suspense>
  );
}

async function Billing({ searchParams }: Pick<PageProps<"/fakturering">, "searchParams">) {
  await connection();
  const [profile, sp, tz, locale, tr] = await Promise.all([getCurrentProfile(), searchParams, getTimeZone(), getLocale(), getT()]);
  const today = todayInTz(tz);
  const month = isMonth(sp.manad) ? sp.manad : previousMonth(today);
  const step: BillingStep = BILLING_STEPS.find((s) => s === sp.steg) ?? "underlag";
  const { from, to } = monthRange(month);

  // Datan hämtas samtidigt som behörigheten kontrolleras (databasen visar ändå bara det man får se)
  const data = Promise.all([getBillingOverview(to), getInvoices(from, to), getInvoiceIndex(), getBillingStart(), getFortnoxInfo()]);
  data.catch(() => {});
  if (!(await isBillingManager(profile))) redirect("/");
  const [customers, invoices, index, billingStart, fortnox] = await data;
  const fortnoxConnected = fortnoxReady(fortnox);
  const fortnoxMessage = typeof sp.fortnox === "string" ? FORTNOX_MESSAGES[sp.fortnox] : undefined;
  const ready = customers.filter((c) => !c.draft_id && c.ready_hours > 0);
  const drafts = invoices.filter((i) => i.status === "utkast");
  const approved = invoices.filter((i) => i.status === "klar");
  // Skickade visas för vald månad (fakturans period), så att varje månads omgång går att följa till slutet
  const sent = invoices.filter((i) => (i.status === "skickad" || i.status === "betald") && i.period_end && i.period_end >= from && i.period_end <= to);
  // Kundens förra faktura per faktura – för att se om beloppet sticker ut
  const prevOf = previousInvoices(index);
  const previous = Object.fromEntries([...drafts, ...approved].flatMap((i) => (prevOf.has(i.id) ? [[i.id, prevOf.get(i.id)!]] : [])));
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
  // Tom lista: länk till steget där det finns något att göra
  const NEXT_LABEL: Record<BillingStep, string> = { underlag: "Till underlaget", granska: "Till granskningen", godkanda: "Till godkända", skickade: "Till skickade" };
  const next = (s: BillingStep) => ({ emptyHref: href({ steg: s }), emptyLabel: NEXT_LABEL[s] });

  return (
    <div className="page">
      <PageHeader
        eyebrow={tr("Fakturering")}
        title={title}
        actions={
          <>
            {isAdmin && <FortnoxButton fortnox={fortnox} openInitially={sp.fortnox === "oppna"} />}
            <MonthNav
              prev={shiftMonth(month, -1)}
              next={shiftMonth(month, 1)}
              current={previousMonth(today)}
              isCurrent={month === previousMonth(today)}
              statsHref={profile && ["admin", "projektledare"].includes(profile.role) ? `/statistik?vy=manad&d=${from}` : null}
            />
          </>
        }
      />

      {fortnoxMessage && (
        <div className="mb-6">
          <Notice tone={fortnoxMessage.ok ? "success" : "warning"}>{tr(fortnoxMessage.text)}</Notice>
        </div>
      )}

      <BillingFlow
        month={month}
        steps={[
          { key: "underlag", count: ready.length, amount: sum(ready) },
          { key: "granska", count: drafts.length, amount: sum(drafts) },
          { key: "godkanda", count: approved.length, amount: sum(approved) },
          { key: "skickade", count: sent.length, amount: sum(sent) },
        ]}
        panels={{
          underlag: (
            <ReadyList customers={customers} month={month} periodEnd={to} billingStart={billingStart} isAdmin={isAdmin} todayISO={today} reviewHref={href({ steg: "granska" })} fortnoxConnected={fortnoxConnected} />
          ),
          granska: <InvoiceList mode="granska" invoices={drafts} isAdmin={isAdmin} previous={previous} {...next(approved.length ? "godkanda" : "underlag")} />,
          godkanda: <InvoiceList mode="godkanda" invoices={approved} isAdmin={isAdmin} previous={previous} fortnox={fortnox} {...next(drafts.length ? "granska" : "underlag")} />,
          skickade: <InvoiceList mode="skickade" invoices={sent} isAdmin={isAdmin} {...next(approved.length ? "godkanda" : drafts.length ? "granska" : "underlag")} />,
        }}
      />
    </div>
  );
}
