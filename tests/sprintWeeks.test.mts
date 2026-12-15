// Tester för hur en sprints tid delas på veckor. Kör: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { sprintWeeks } from "../src/lib/week.ts";

const d = (s: string) => new Date(`${s}T00:00:00`);

test("en sprint tis–mån delas på två veckor, inte tre", () => {
  assert.deepEqual(sprintWeeks(d("2026-12-15"), d("2026-12-28"), d("2026-12-15")), ["2026-12-14", "2026-12-21"]);
});

test("en sprint mån–fre två veckor senare", () => {
  assert.deepEqual(sprintWeeks(d("2026-12-14"), d("2026-12-25"), d("2026-12-14")), ["2026-12-14", "2026-12-21"]);
});

test("andra veckan: bara den återstående veckan", () => {
  assert.deepEqual(sprintWeeks(d("2026-12-15"), d("2026-12-28"), d("2026-12-22")), ["2026-12-21"]);
});

test("en sprint som tagit slut läggs på den här veckan", () => {
  assert.deepEqual(sprintWeeks(d("2026-11-30"), d("2026-12-11"), d("2026-12-16")), ["2026-12-14"]);
});

test("en sprint på en vecka", () => {
  assert.deepEqual(sprintWeeks(d("2026-12-14"), d("2026-12-18"), d("2026-12-14")), ["2026-12-14"]);
});

test("en sprint som börjar en lördag räknas från veckan efter", () => {
  assert.deepEqual(sprintWeeks(d("2026-12-19"), d("2027-01-01"), d("2026-12-16")), ["2026-12-21", "2026-12-28"]);
});
