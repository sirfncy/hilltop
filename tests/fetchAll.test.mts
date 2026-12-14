import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAll } from "../src/lib/supabase/fetchAll.ts";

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

test("tom tabell ger tom lista", async () => {
  const { data } = await fetchAll(fakeDb(0, 1000).query);
  assert.equal(data.length, 0);
});
