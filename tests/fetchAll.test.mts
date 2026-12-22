import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAll, fetchIn } from "../src/lib/supabase/fetchAll.ts";

// Låtsasdatabas med ett tak per anrop, som Supabases max_rows
function fakeDb(total: number, serverCap: number) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }));
  let calls = 0;
  const query = async (from: number, to: number) => {
    calls++;
    return { data: rows.slice(from, Math.min(to + 1, from + serverCap)), error: null };
  };
  return { query, calls: () => calls };
}

test("hämtar alla rader över flera sidor", async () => {
  const db = fakeDb(2500, 1000);
  const { data } = await fetchAll(db.query);
  assert.equal(data.length, 2500);
  assert.deepEqual(data.map((r) => r.id), Array.from({ length: 2500 }, (_, i) => i));
});

test("tappar inga rader när servern har lägre tak än sidstorleken", async () => {
  const db = fakeDb(1234, 500);
  const { data } = await fetchAll(db.query, 1000);
  assert.equal(data.length, 1234);
});

test("frågar bara en gång när allt får plats på en sida", async () => {
  const db = fakeDb(16, 1000);
  const { data } = await fetchAll(db.query);
  assert.equal(data.length, 16);
  assert.equal(db.calls(), 1);
});

test("tappar inga rader när antalet råkar vara jämnt", async () => {
  for (const [total, cap] of [[200, 1000], [300, 100], [1000, 1000], [1100, 100]]) {
    const { data } = await fetchAll(fakeDb(total, cap).query);
    assert.equal(data.length, total);
  }
});

test("tom tabell ger tom lista", async () => {
  const { data } = await fetchAll(fakeDb(0, 1000).query);
  assert.equal(data.length, 0);
});

test("fetchIn delar upp långa id-listor och slår ihop svaren", async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
  const sizes: number[] = [];
  const { data, error } = await fetchIn(ids, async (chunk) => {
    sizes.push(chunk.length);
    return { data: chunk.map((id) => ({ id })), error: null };
  });
  assert.equal(error, null);
  assert.deepEqual(sizes, [100, 100, 50]);
  assert.equal(data.length, 250);
});

test("fetchIn utan id:n frågar inte alls, och lämnar tillbaka fel från en omgång", async () => {
  let calls = 0;
  const empty = await fetchIn([], async () => ({ data: [(calls++, { id: 1 })], error: null }));
  assert.equal(calls, 0);
  assert.equal(empty.data.length, 0);
  const failed = await fetchIn(["a"], async () => ({ data: null, error: { message: "nej" } }));
  assert.equal(failed.error?.message, "nej");
});
