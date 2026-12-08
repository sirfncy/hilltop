// Tester för datum, tidszoner och helgdagar. Kör: npm test
// (Nodes inbyggda testverktyg – inga extra paket.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { clockInTz, dateInTz, dayRangeUtc, safeTz, shiftISODate, zonedToUtc } from "../src/lib/timezone.ts";
import { holidayName, isWorkday, swedishHolidays } from "../src/lib/holidays.ts";
import { isoWeekNumber } from "../src/lib/week.ts";

test("samma tidpunkt är olika kalenderdagar i Sverige och Pakistan", () => {
  // 21:30 UTC = 22:30 i Stockholm (samma dag) men 02:30 nästa dag i Karachi
  const at = "2026-12-07T21:30:00Z";
  assert.equal(dateInTz(at, "Europe/Stockholm"), "2026-12-07");
  assert.equal(dateInTz(at, "Asia/Karachi"), "2026-12-08");
});

test("klockslag visas i användarens tidszon", () => {
  const at = "2026-12-07T08:00:00Z";
  assert.equal(clockInTz(at, "Europe/Stockholm"), "09:00");
  assert.equal(clockInTz(at, "Asia/Karachi"), "13:00");
});

test("lokal tid → UTC, även över sommartidsskiftet", () => {
  assert.equal(zonedToUtc("2026-12-07", "09:00", "Asia/Karachi"), "2026-12-07T04:00:00.000Z");
  assert.equal(zonedToUtc("2026-12-07", "09:00", "Europe/Stockholm"), "2026-12-07T08:00:00.000Z"); // vintertid +1
  assert.equal(zonedToUtc("2026-07-01", "09:00", "Europe/Stockholm"), "2026-07-01T07:00:00.000Z"); // sommartid +2
  // Sommartid börjar 29 mars 2026 kl 02 → 03 i Sverige
  assert.equal(zonedToUtc("2026-03-29", "12:00", "Europe/Stockholm"), "2026-03-29T10:00:00.000Z");
});

test("en dag i Stockholm är 23 timmar när sommartiden börjar", () => {
  const { from, to } = dayRangeUtc("2026-03-29", "Europe/Stockholm");
  assert.equal((Date.parse(to) - Date.parse(from)) / 3_600_000, 23);
});

test("flytta datum över månads- och årsskiften", () => {
  assert.equal(shiftISODate("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftISODate("2028-03-01", -1), "2028-02-29"); // skottår
});

test("ogiltig tidszon faller tillbaka på standard", () => {
  assert.equal(safeTz("Mars/Olympus"), "Europe/Stockholm");
  assert.equal(safeTz(null), "Europe/Stockholm");
  assert.equal(safeTz("Asia/Karachi"), "Asia/Karachi");
});

test("svenska röda dagar 2026", () => {
  assert.equal(holidayName("2026-04-03"), "Långfredagen");
  assert.equal(holidayName("2026-04-06"), "Annandag påsk");
  assert.equal(holidayName("2026-05-14"), "Kristi himmelsfärdsdag");
  assert.equal(holidayName("2026-06-19"), "Midsommarafton");
  assert.equal(holidayName("2026-10-31"), "Alla helgons dag");
  assert.equal(swedishHolidays(2026).size, 16);
});

test("arbetsdagar: vardag ja, helg och röd dag nej", () => {
  assert.equal(isWorkday("2026-12-08"), true); // tisdag
  assert.equal(isWorkday("2026-12-12"), false); // lördag
  assert.equal(isWorkday("2026-12-24"), false); // julafton
});

test("veckonummer enligt ISO", () => {
  assert.equal(isoWeekNumber(new Date("2026-12-08T12:00:00")), 50);
  assert.equal(isoWeekNumber(new Date("2027-01-01T12:00:00")), 53); // 2026 har vecka 53
  assert.equal(isoWeekNumber(new Date("2027-01-04T12:00:00")), 1);
});

