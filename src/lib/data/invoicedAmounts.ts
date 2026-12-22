/**
 * Fakturerat belopp utifrån fakturornas egna rader (frysta priser, egna rader inräknade) – inte dagens timpris.
 * Varje rad fördelas på fakturans tidposter efter debiterade timmar, så att beloppet hamnar på dagarna då
 * arbetet gjordes. Summan av andelarna är alltid fakturans hela belopp.
 *  · Tidsrad: på tidposterna den räknades fram ur (delprojekt + arbetstyp eller person).
 *  · Egen rad (fastpris, utlägg): på fakturans alla tidposter.
 *  · Faktura helt utan tid: hela beloppet på sista dagen i fakturans period.
 */
export type InvoicedInvoice = { id: string; project_id: string | null; period_end: string | null; grouping: string };
export type InvoicedRow = {
  invoice_id: string;
  kind: string;
  quantity: number | string;
  unit_price: number | string | null;
  subproject_id: string | null;
  work_type_id: string | null;
  user_id: string | null;
};
export type InvoicedEntry = {
  id: string;
  invoice_id: string | null;
  hours: number | string;
  invoice_hours: number | string | null;
  subproject_id: string | null;
  work_type_id: string | null;
  user_id: string | null;
};

const byInvoice = <T extends { invoice_id: string | null }>(items: T[]) => {
  const map = new Map<string, T[]>();
  for (const x of items) {
    if (!x.invoice_id) continue;
    const list = map.get(x.invoice_id);
    if (list) list.push(x);
    else map.set(x.invoice_id, [x]);
  }
  return map;
};

/** `entries` ska vara ALLA tidposter på fakturorna, även de utanför perioden man tittar på. */
export function invoicedAmounts(invoices: InvoicedInvoice[], rows: InvoicedRow[], entries: InvoicedEntry[]) {
  const byEntry = new Map<string, number>();
  const withoutTime: { project_id: string | null; date: string | null; amount: number }[] = [];
  const rowsOf = byInvoice(rows);
  const entriesOf = byInvoice(entries);
  const hoursOf = (e: InvoicedEntry) => Number(e.invoice_hours ?? e.hours);

  for (const inv of invoices) {
    const timed = (entriesOf.get(inv.id) ?? []).filter((e) => hoursOf(e) > 0);
    let noTime = 0;
    for (const row of rowsOf.get(inv.id) ?? []) {
      const amount = Number(row.quantity) * Number(row.unit_price ?? 0);
      if (!amount) continue;
      const matching =
        row.kind === "time"
          ? timed.filter(
              (e) =>
                e.subproject_id === row.subproject_id &&
                (inv.grouping !== "work_type" || e.work_type_id === row.work_type_id) &&
                (inv.grouping !== "person" || e.user_id === row.user_id),
            )
          : [];
      const target = matching.length ? matching : timed;
      const total = target.reduce((s, e) => s + hoursOf(e), 0);
      if (!total) {
        noTime += amount;
        continue;
      }
      for (const e of target) byEntry.set(e.id, (byEntry.get(e.id) ?? 0) + (amount * hoursOf(e)) / total);
    }
    if (noTime) withoutTime.push({ project_id: inv.project_id, date: inv.period_end, amount: noTime });
  }
  return { byEntry, withoutTime };
}
