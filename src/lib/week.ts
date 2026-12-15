/**
 * Hjälpfunktioner för datum och veckor (måndag som första dag).
 * Date-objekten här står för kalenderdagar. Utgå från todayDateInTz(tz) i
 * "@/lib/timezone" – inte new Date() – så att "idag" är användarens lokala dag.
 */

export function startOfWeek(date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

export function addDays(date: Date, days: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function toISODate(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isoWeekNumber(date: Date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/**
 * Veckorna (måndagar, YYYY-MM-DD) som en sprints tid ska delas på. En sprint är högst två veckor:
 * den vecka den börjar och veckan efter – även om slutdatumet råkar hamna på måndagen i en tredje
 * vecka. Börjar den en helg räknas nästa vecka som första. Veckor före `today` är redan förbi och
 * tas bort; har hela sprinten passerat läggs tiden på veckan `today` ligger i.
 */
export function sprintWeeks(from: Date, to: Date, today: Date): string[] {
  const first = from.getDay() === 0 || from.getDay() === 6 ? startOfWeek(addDays(from, 7)) : startOfWeek(from);
  const weeks = [first];
  if (startOfWeek(to) > first) weeks.push(addDays(first, 7));
  const thisMonday = startOfWeek(today);
  const left = weeks.filter((w) => w >= thisMonday).map(toISODate);
  return left.length ? left : [toISODate(thisMonday)];
}
