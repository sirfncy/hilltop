import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { InvoiceSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getFortnoxInfo, getInvoice, getInvoiceIndex, isBillingManager } from "@/lib/data/billing";
import { invoiceQueue, previousInvoices } from "@/lib/billing";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { InvoiceView } from "./InvoiceView";
import { claudeEnabled } from "@/lib/ai/claude";

export const metadata = { title: "Faktura · Hilltop" };

export default function Page({ params }: PageProps<"/fakturering/[id]">) {
  return (
    <Suspense fallback={<div className="page"><InvoiceSkeleton /></div>}>
      <Invoice params={params} />
    </Suspense>
  );
}

async function Invoice({ params }: Pick<PageProps<"/fakturering/[id]">, "params">) {
  await connection();
  const [profile, { id }, tz] = await Promise.all([getCurrentProfile(), params, getTimeZone()]);
  // Ogiltiga id:n (inte uuid) ger "finns inte" i stället för ett databasfel
  if (!/^[0-9a-f-]{36}$/i.test(id) && !id.startsWith("demo-")) notFound();
  // Fakturan hämtas samtidigt som behörigheten kontrolleras (databasen visar ändå bara det man får se)
  const data = Promise.all([getInvoice(id), getFortnoxInfo(), getInvoiceIndex(), claudeEnabled("invoiceSummary")]);
  data.catch(() => {});
  if (!(await isBillingManager(profile))) redirect("/");
  const [invoice, fortnox, index, claude] = await data;
  if (!invoice) notFound();
  // Kön (förra/nästa i samma steg) och kundens förra faktura, från en lätt lista över alla fakturor
  const queue = invoiceQueue(index, invoice);
  const previous = previousInvoices(index).get(invoice.id) ?? null;
  return (
    <div className="page">
      <InvoiceView invoice={invoice} todayISO={todayInTz(tz)} fortnox={fortnox} queue={queue} previous={previous} claude={claude} />
    </div>
  );
}
