/**
 * Svenska röda dagar (och julafton, midsommarafton, nyårsafton som är lediga hos de flesta).
 * Räknas fram per år – inget behöver läggas in för hand.
 * Samma regler finns i databasen (public.holiday_name) för flex och semesterdagar.
 */

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function addDaysISO(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Påskdagen (gregorianska kalendern). */
function easterSunday(y: number) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** Första dagen med en viss veckodag (0 = sön … 6 = lör) från och med ett datum. */
function firstWeekdayFrom(date: string, weekday: number) {
  const d = new Date(`${date}T12:00:00Z`);
  while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const cache = new Map<number, Map<string, string>>();

/** Alla lediga helgdagar ett år: datum → namn. */
export function swedishHolidays(year: number): Map<string, string> {
  const hit = cache.get(year);
  if (hit) return hit;
  const easter = easterSunday(year);
  const list: [string, string][] = [
    [iso(year, 1, 1), "Nyårsdagen"],
    [iso(year, 1, 6), "Trettondedag jul"],
    [addDaysISO(easter, -2), "Långfredagen"],
    [easter, "Påskdagen"],
    [addDaysISO(easter, 1), "Annandag påsk"],
    [iso(year, 5, 1), "Första maj"],
    [addDaysISO(easter, 39), "Kristi himmelsfärdsdag"],
    [addDaysISO(easter, 49), "Pingstdagen"],
    [iso(year, 6, 6), "Sveriges nationaldag"],
    [firstWeekdayFrom(iso(year, 6, 19), 5), "Midsommarafton"],
    [firstWeekdayFrom(iso(year, 6, 20), 6), "Midsommardagen"],
    [firstWeekdayFrom(iso(year, 10, 31), 6), "Alla helgons dag"],
    [iso(year, 12, 24), "Julafton"],
    [iso(year, 12, 25), "Juldagen"],
    [iso(year, 12, 26), "Annandag jul"],
    [iso(year, 12, 31), "Nyårsafton"],
  ];
  const map = new Map(list);
  cache.set(year, map);
  return map;
}

/** Namnet på helgdagen, eller null om det är en vanlig dag. date = YYYY-MM-DD. */
export function holidayName(date: string): string | null {
  return swedishHolidays(Number(date.slice(0, 4))).get(date) ?? null;
}

/** Dagen före en röd dag på en vardag (en arbetsdag vars nästa dag är ledig helgdag). */
export function isHolidayEve(date: string): boolean {
  if (!isWorkday(date)) return false;
  const next = addDaysISO(date, 1);
  const day = new Date(`${next}T12:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6 && holidayName(next) !== null;
}

/** Arbetsdag = måndag–fredag som inte är en röd dag. */
export function isWorkday(date: string): boolean {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6 && !holidayName(date);
}
