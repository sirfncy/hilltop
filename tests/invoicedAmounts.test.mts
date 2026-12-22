import { test } from "node:test";
import assert from "node:assert/strict";
import { invoicedAmounts, type InvoicedEntry, type InvoicedRow } from "../src/lib/data/invoicedAmounts.ts";

const inv = (grouping = "work_type") => ({ id: "f1", project_id: "p1", period_end: "2026-11-30", grouping });
const row = (x: Partial<InvoicedRow>): InvoicedRow => ({ invoice_id: "f1", kind: "time", quantity: 1, unit_price: 1000, subproject_id: null, work_type_id: null, user_id: null, ...x });
const entry = (id: string, x: Partial<InvoicedEntry> = {}): InvoicedEntry => ({ id, invoice_id: "f1", hours: 1, invoice_hours: null, subproject_id: null, work_type_id: null, user_id: "u1", ...x });
const sum = (m: Map<string, number>) => [...m.values()].reduce((s, n) => s + n, 0);

test("tidsrader följer fakturans frysta pris och rätt arbetstyp", () => {
  const { byEntry, withoutTime } = invoicedAmounts(
    [inv()],
    [row({ quantity: 4, unit_price: 1000, work_type_id: "design" }), row({ quantity: 2, unit_price: 1500 })],
    [entry("a", { hours: 3, work_type_id: "design" }), entry("b", { hours: 1, work_type_id: "design" }), entry("c", { hours: 2 })],
  );
  assert.deepEqual(Object.fromEntries(byEntry), { a: 3000, b: 1000, c: 3000 });
  assert.equal(withoutTime.length, 0);
});

test("egna rader fördelas på all tid efter timmar, och summan är hela fakturan", () => {
  const { byEntry } = invoicedAmounts(
    [inv("project")],
    [row({ quantity: 4, unit_price: 1000 }), row({ kind: "manual", quantity: 1, unit_price: 800 })],
    [entry("okt", { hours: 1, work_type_id: "design" }), entry("nov", { hours: 3 })],
  );
  assert.equal(byEntry.get("okt"), 1200);
  assert.equal(byEntry.get("nov"), 3600);
  assert.equal(sum(byEntry), 4800);
});

test("justerade timmar styr fördelningen, och 0 timmar ger 0 kr", () => {
  const { byEntry } = invoicedAmounts([inv("person")], [row({ quantity: 4, user_id: "u1" })], [entry("a", { hours: 8, invoice_hours: 4 }), entry("b", { hours: 2, invoice_hours: 0 })]);
  assert.equal(byEntry.get("a"), 4000);
  assert.equal(byEntry.has("b"), false);
});

test("tidsrad som inte längre matchar någon tid fördelas på hela fakturan", () => {
  const { byEntry } = invoicedAmounts([inv()], [row({ quantity: 2, subproject_id: "borttaget" })], [entry("a"), entry("b")]);
  assert.deepEqual(Object.fromEntries(byEntry), { a: 1000, b: 1000 });
});

test("faktura utan tid läggs på periodens sista dag", () => {
  const { byEntry, withoutTime } = invoicedAmounts([inv()], [row({ kind: "manual", quantity: 1, unit_price: 20000 })], []);
  assert.equal(byEntry.size, 0);
  assert.deepEqual(withoutTime, [{ project_id: "p1", date: "2026-11-30", amount: 20000 }]);
});
