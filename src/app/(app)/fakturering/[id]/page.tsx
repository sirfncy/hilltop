import { Suspense } from "react";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { InvoiceSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getFortnoxInfo, getInvoice, getInvoices, isBillingManager } from "@/lib/data/billing";
import { invoiceQueue, previousInvoices } from "@/lib/billing";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { InvoiceView } from "./InvoiceView";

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
  const profile = await getCurrentProfile();
  if (!(await isBillingManager(profile))) redirect("/");
  const [{ id }, tz] = await Promise.all([params, getTimeZone()]);
  // Ogiltiga id:n (inte uuid) ger "finns inte" i stället för ett databasfel
  if (!/^[0-9a-f-]{36}$/i.test(id) && !id.startsWith("demo-")) notFound();
  const [invoice, fortnox, all] = await Promise.all([getInvoice(id), getFortnoxInfo(), getInvoices()]);
  if (!invoice) notFound();
  // Kön (förra/nästa i samma steg) och kundens förra faktura räknas på samma lista som stegen visar
  const queue = invoiceQueue(all, invoice);
  const previous = previousInvoices([invoice, ...all.filter((i) => i.id !== invoice.id)]).get(invoice.id) ?? null;
  return (
    <div className="page">
      <InvoiceView invoice={invoice} todayISO={todayInTz(tz)} fortnox={fortnox} queue={queue} previous={previous} />
    </div>
  );
}
