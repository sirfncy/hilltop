import type { Reads } from "@/lib/reads";
import { savesDone } from "@/lib/saves";
import { noticeVersion } from "@/lib/staleVersion";

type Name = keyof Reads;
type Answer<K extends Name> = Awaited<ReturnType<Reads[K]>>;

/**
 * Det här går i väg direkt: sökningar medan man skriver, kontroller i bakgrunden och allt som väntar på Google,
 * Fortnox eller Claude. Övriga läsningar visar sådant du själv kan ha ändrat ett ögonblick tidigare, och väntar
 * därför in det som är på väg att sparas, så att du aldrig ser gamla uppgifter.
 */
const AT_ONCE = new Set<Name>([
  "searchEverything",
  "searchTasks",
  "resolveTaskKeys",
  "getReminderStatus",
  "getNewNotifications",
  "nextMeet",
  "loadWeekEvents",
  "importMeetings",
  "listMeetingRooms",
  "checkAvailability",
  "busyRooms",
  "findFortnoxCustomers",
  "checkFortnoxCustomer",
  "askHilltop",
  "getDaySummary",
  "ensureInvoiceSummary",
  "autoTaskFromMail",
]);

/**
 * Hämtar något från servern: `await read("searchTasks", "logga")`. Använd alltid den här i webbläsaren, aldrig en
 * serveråtgärd: Next skickar serveråtgärder en i taget, så en läsning skulle stå i kö bakom en sparning, Google
 * Kalender eller ett svar från Claude. Läsningarna här går samtidigt. Kastar om det inte gick.
 */
export async function read<K extends Name>(name: K, ...args: Parameters<Reads[K]>): Promise<Answer<K>> {
  if (!AT_ONCE.has(name)) await savesDone();
  const res = await fetch(`/api/read/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
    redirect: "error", // utloggad: proxyn skickar till inloggningen, och den sidan är inget svar
  });
  // Går något sönder på servern är svaret tomt
  const { value, version }: { value: Answer<K>; version?: string } = await res.json().catch(() => ({}));
  noticeVersion(version);
  if (!res.ok) throw new Error(`read ${name}: ${res.status}`);
  return value;
}

/**
 * Läsningar som går samtidigt kan svara i fel ordning. `const isNewer = ask()` när frågan ställs och
 * `if (isNewer())` när svaret kommit: ett äldre svar släpps aldrig fram efter ett nyare.
 */
export function answersInOrder() {
  let asked = 0;
  let shown = 0;
  return () => {
    const mine = ++asked;
    return () => {
      if (mine < shown) return false;
      shown = mine;
      return true;
    };
  };
}
