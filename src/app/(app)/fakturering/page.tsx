import { Suspense, type ReactNode } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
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
import { BillingSettingsButton } from "./Fortnox";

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
  const { manad, steg, fortnox } = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);
  const { redirectTo, page } = await BillingContent({ manad: one(manad), steg: one(steg), fortnox: one(fortnox) });
  if (redirectTo) redirect(redirectTo);
  return page;
}

type Params = { manad: string | null; steg: string | null; fortnox: string | null };

/**
 * Fakturering. Privat cache: kan förhämtas när man för musen över Fakturering i menyn.
 * Omdirigeringen görs utanför cachen, så här lämnas bara adressen tillbaka.
 */
async function BillingContent(sp: Params): Promise<{ redirectTo?: string; page?: ReactNode }> {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(async () => {
    const page = await renderBilling(sp);
    return page ? { page } : { redirectTo: "/" };
  });
}

async function renderBilling(sp: Params) {
  // Tidszonen avgör vilken månad som visas; datan hämtas sedan samtidigt som behörigheten kontrolleras
  // (databasen visar ändå bara det man får se)
  const monthP = getTimeZone().then((tz) => {
    const today = todayInTz(tz);
    return { today, month: isMonth(sp.manad) ? sp.manad : previousMonth(today) };
  });
  const data = monthP.then(({ month }) => {
    const { from, to } = monthRange(month);
    return Promise.all([getBillingOverview(to), getInvoices(from, to), getInvoiceIndex(), getBillingStart(), getFortnoxInfo()]);
  });
  data.catch(() => {});
  const [profile, { today, month }, locale, tr] = await Promise.all([getCurrentProfile(), monthP, getLocale(), getT()]);
  const step: BillingStep = BILLING_STEPS.find((s) => s === sp.steg) ?? "underlag";
  const { from, to } = monthRange(month);
  if (!(await isBillingManager(profile))) return null;
  const [customers, invoices, index, billingStart, fortnox] = await data;
  const fortnoxConnected = fortnoxReady(fortnox);
  const fortnoxMessage = sp.fortnox ? FORTNOX_MESSAGES[sp.fortnox] : undefined;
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

  return (
    <div className="page">
      <PageHeader
        eyebrow={tr("Fakturering")}
        title={title}
        actions={
          <>
            
            <MonthNav
              prev={shiftMonth(month, -1)}
              next={shiftMonth(month, 1)}
              current={previousMonth(today)}
              isCurrent={month === previousMonth(today)}
            />
            {isAdmin && <BillingSettingsButton fortnox={fortnox} billingStart={billingStart} todayISO={today} openInitially={sp.fortnox === "oppna"} />}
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
            <ReadyList customers={customers} month={month} periodEnd={to} billingStart={billingStart} reviewHref={href({ steg: "granska" })} fortnoxConnected={fortnoxConnected} />
          ),
          granska: <InvoiceList mode="granska" invoices={drafts} isAdmin={isAdmin} previous={previous} />,
          godkanda: <InvoiceList mode="godkanda" invoices={approved} isAdmin={isAdmin} previous={previous} fortnox={fortnox} />,
          skickade: <InvoiceList mode="skickade" invoices={sent} isAdmin={isAdmin} />,
        }}
      />
    </div>
  );
}
