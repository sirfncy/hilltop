// Tester för allokeringsblock som dras ut över flera veckor. Kör: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGroups, dragSpan, packLanes, spreadHours, weekAt, type BlockRow } from "../src/lib/allocationGroups.ts";

const WEEKS = ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"];
const row = (id: string, week: number, hours: number, groupId = id, projectId = "p1"): BlockRow => ({
  id,
  week: WEEKS[week],
  hours,
  groupId,
  projectId,
  note: null,
  taskId: null,
});
const sum = (a: number[]) => Math.round(a.reduce((s, h) => s + h, 0) * 10) / 10;

test("tiden fördelas jämnt och summan är alltid densamma", () => {
  assert.deepEqual(spreadHours(40, 1), [40]);
  assert.deepEqual(spreadHours(40, 2), [20, 20]);
  assert.deepEqual(spreadHours(40, 3), [13.4, 13.3, 13.3]);
  assert.deepEqual(spreadHours(8, 3), [2.7, 2.7, 2.6]);
  assert.deepEqual(spreadHours(0.3, 3), [0.1, 0.1, 0.1]);
  for (const total of [1, 7.5, 13.3, 40, 37.7, 100]) {
    for (let n = 1; n <= 8; n++) {
      const parts = spreadHours(total, n);
      if (!parts) continue;
      assert.equal(sum(parts), total, `${total} h på ${n} veckor`);
      assert.ok(Math.max(...parts) - Math.min(...parts) <= 0.1 + 1e-9, "skillnaden mellan veckor är högst en tiondel");
    }
  }
});

test("för lite tid går inte att dra ut", () => {
  assert.equal(spreadHours(0.2, 3), null);
  assert.equal(spreadHours(5, 0), null);
});

test("dra fram och tillbaka ger samma timmar som från början", () => {
  const start = 40;
  const wide = spreadHours(start, 3)!;
  const back = spreadHours(sum(wide), 1)!;
  assert.deepEqual(back, [40]);
});

test("ett block i följd blir en stapel som går att dra i", () => {
  const groups = buildGroups(WEEKS, [row("a", 2, 13.3, "g"), row("b", 1, 13.4, "g"), row("c", 3, 13.3, "g")]);
  assert.equal(groups.length, 1);
  assert.deepEqual({ first: groups[0].first, last: groups[0].last, resizable: groups[0].resizable }, { first: 1, last: 3, resizable: true });
  assert.deepEqual(groups[0].hours, [13.4, 13.3, 13.3]);
  assert.equal(groups[0].anchorId, "b");
});

test("rader utan grupp blir egna staplar", () => {
  const groups = buildGroups(WEEKS, [row("a", 0, 8), row("b", 1, 8)]);
  assert.equal(groups.length, 2);
  assert.ok(groups.every((g) => g.first === g.last && g.resizable));
});

test("en grupp med hål delas upp och går inte att dra i", () => {
  const groups = buildGroups(WEEKS, [row("a", 0, 8, "g"), row("b", 2, 8, "g")]);
  assert.equal(groups.length, 2);
  assert.ok(groups.every((g) => !g.resizable));
  assert.notEqual(groups[0].key, groups[1].key);
});

test("dubbletter samma vecka i en grupp går inte att dra i", () => {
  const groups = buildGroups(WEEKS, [row("a", 0, 8, "g"), row("b", 0, 4, "g"), row("c", 1, 8, "g")]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].resizable, false);
  assert.deepEqual(groups[0].hours, [12, 8]);
});

test("veckor utanför och tomma rader räknas inte", () => {
  const groups = buildGroups(WEEKS, [row("a", 0, 0), { ...row("b", 0, 8), week: "2020-01-06" }]);
  assert.equal(groups.length, 0);
});

test("block som började tidigare saknar vänsterkant, block som fortsätter efteråt går inte att dra", () => {
  const before = buildGroups(WEEKS, [row("a", 0, 8, "g"), row("b", 1, 8, "g")], { before: new Set(["g"]), after: new Set() })[0];
  assert.equal(before.startsBefore, true);
  assert.equal(before.resizable, true);
  const after = buildGroups(WEEKS, [row("a", 6, 8, "h"), row("b", 7, 8, "h")], { before: new Set(), after: new Set(["h"]) })[0];
  assert.equal(after.endsAfter, true);
  assert.equal(after.resizable, false);
  // Ett block som slutar före sista veckan kan inte fortsätta efteråt
  const inside = buildGroups(WEEKS, [row("a", 2, 8, "h")], { before: new Set(["h"]), after: new Set(["h"]) })[0];
  assert.equal(inside.startsBefore, false);
  assert.equal(inside.endsAfter, false);
});

test("överlappande block hamnar i olika banor", () => {
  const lanes = packLanes([
    { first: 0, last: 2 },
    { first: 1, last: 1 },
    { first: 3, last: 4 },
    { first: 2, last: 3 },
  ]);
  assert.equal(lanes.length, 2);
  for (const lane of lanes) for (let i = 1; i < lane.length; i++) assert.ok(lane[i - 1].last < lane[i].first);
});

test("en egen bana per kund, även när blocken inte överlappar", () => {
  const lanes = packLanes(
    [
      { first: 0, last: 0, p: "a" },
      { first: 1, last: 1, p: "b" },
      { first: 2, last: 3, p: "a" },
      { first: 2, last: 2, p: "a" },
    ],
    (x) => x.p,
  );
  // Kund a: två banor (veckorna 2–3 och 2 överlappar), kund b: en bana
  assert.equal(lanes.length, 3);
  for (const lane of lanes) {
    assert.ok(lane.every((x) => x.p === lane[0].p));
    for (let i = 1; i < lane.length; i++) assert.ok(lane[i - 1].last < lane[i].first);
  }
});

test("rätt vecka under fingret, även utanför tabellen", () => {
  assert.equal(weekAt(10, 0, 100, 0, 7), 0);
  assert.equal(weekAt(250, 0, 100, 0, 7), 2);
  assert.equal(weekAt(-500, 0, 100, 0, 7), 0);
  assert.equal(weekAt(5000, 0, 100, 0, 7), 7);
  assert.equal(weekAt(50, 0, 0, 3, 7), 3);
});

test("dra i kanterna", () => {
  // Höger kant utåt: 1 → 3 veckor
  assert.deepEqual(dragSpan("end", 2, 2, 4, 0, 7), { first: 2, last: 4 });
  // Vänster kant utåt
  assert.deepEqual(dragSpan("start", 2, 4, 0, 0, 7), { first: 0, last: 4 });
  // Kanten kan inte passera den andra – minst en vecka kvar
  assert.deepEqual(dragSpan("start", 2, 4, 6, 0, 7), { first: 4, last: 4 });
  assert.deepEqual(dragSpan("end", 2, 4, 0, 0, 7), { first: 2, last: 2 });
  // Inte före första veckan eller efter sista
  assert.deepEqual(dragSpan("start", 2, 4, -3, 0, 7), { first: 0, last: 4 });
  assert.deepEqual(dragSpan("end", 2, 4, 12, 0, 7), { first: 2, last: 7 });
});
