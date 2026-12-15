/**
 * Allokeringsblock som sträcker sig över flera veckor (rader med samma group_id).
 * Ren logik utan databas, så att den går att testa: se tests/allocationGroups.test.mts.
 */

/** En rad i tabellen allocations (kind = 'block') inom de veckor som visas. */
export type BlockRow = {
  id: string;
  week: string;
  hours: number;
  /** group_id, eller radens eget id om den inte hör till någon grupp */
  groupId: string;
  projectId: string;
  note: string | null;
  taskId: string | null;
};

/** Ett sammanhängande block som ritas som en stapel över veckorna `first`–`last` (index bland de visade veckorna). */
export type AllocationGroup = {
  /** Unik nyckel för stapeln */
  key: string;
  groupId: string;
  /** En av blockets rader – skickas till servern när blocket dras */
  anchorId: string;
  projectId: string;
  note: string | null;
  taskId: string | null;
  first: number;
  last: number;
  /** Timmar per vecka, från `first` till `last` */
  hours: number[];
  /** Blocket började en vecka som redan varit (före första visade veckan) */
  startsBefore: boolean;
  /** Blocket fortsätter efter sista visade veckan */
  endsAfter: boolean;
  /** Går att dra i (ett enda sammanhängande block utan dubbletter) */
  resizable: boolean;
};

/**
 * Bygger staplar av raderna. Raderna i en grupp ska ligga i följd; gör de inte det (gamla data)
 * ritas varje sammanhängande del för sig och går inte att dra i.
 */
export function buildGroups(
  weeks: string[],
  rows: BlockRow[],
  outside: { before: Set<string>; after: Set<string> } = { before: new Set(), after: new Set() },
): AllocationGroup[] {
  const index = new Map(weeks.map((w, i) => [w, i]));
  const byGroup = new Map<string, (BlockRow & { i: number })[]>();
  for (const r of rows) {
    const i = index.get(r.week);
    if (i === undefined || !(r.hours > 0)) continue;
    const list = byGroup.get(r.groupId) ?? [];
    list.push({ ...r, i });
    byGroup.set(r.groupId, list);
  }

  const result: AllocationGroup[] = [];
  for (const [groupId, list] of byGroup) {
    list.sort((a, b) => a.i - b.i || a.id.localeCompare(b.id));
    const duplicates = list.some((r, n) => n > 0 && list[n - 1].i === r.i);
    // Dela upp i sammanhängande delar
    const runs: (typeof list)[] = [];
    for (const r of list) {
      const run = runs[runs.length - 1];
      if (run && r.i <= run[run.length - 1].i + 1) run.push(r);
      else runs.push([r]);
    }
    const intact = runs.length === 1 && !duplicates;
    runs.forEach((run, n) => {
      const first = run[0].i;
      const last = run[run.length - 1].i;
      const hours = Array.from({ length: last - first + 1 }, (_, k) => run.filter((r) => r.i === first + k).reduce((s, r) => s + r.hours, 0));
      const startsBefore = n === 0 && first === 0 && outside.before.has(groupId);
      const endsAfter = n === runs.length - 1 && last === weeks.length - 1 && outside.after.has(groupId);
      result.push({
        key: runs.length === 1 ? groupId : `${groupId}:${first}`,
        groupId,
        anchorId: run[0].id,
        projectId: run[0].projectId,
        note: run[0].note,
        taskId: run[0].taskId,
        first,
        last,
        hours,
        startsBefore,
        endsAfter,
        // Delar efter de visade veckorna syns inte här, så tiden kan inte fördelas rätt i webbläsaren
        resizable: intact && !endsAfter,
      });
    });
  }
  return result.sort((a, b) => a.first - b.first || b.last - a.last || a.key.localeCompare(b.key));
}

/**
 * Lägger staplarna i rader (banor) så att inga överlappar. Längre/tidigare staplar först.
 * Med `keyOf` delar bara staplar med samma nyckel bana – t.ex. en egen rad per kund.
 */
export function packLanes<T extends { first: number; last: number }>(items: T[], keyOf?: (item: T) => string): T[][] {
  const lanes: T[][] = [];
  const sorted = [...items].sort((a, b) => a.first - b.first || b.last - a.last);
  for (const item of sorted) {
    const lane = lanes.find((l) => l[l.length - 1].last < item.first && (!keyOf || keyOf(l[0]) === keyOf(item)));
    if (lane) lane.push(item);
    else lanes.push([item]);
  }
  return lanes;
}

/**
 * Fördelar `total` timmar jämnt på `n` veckor i tiondels timmar (samma som databasen):
 * 40 h på 3 veckor = 13,4 + 13,3 + 13,3. null om tiden inte räcker till en tiondel per vecka.
 */
export function spreadHours(total: number, n: number): number[] | null {
  const tenths = Math.round(total * 10);
  if (n < 1 || tenths < n) return null;
  const base = Math.floor(tenths / n);
  const extra = tenths - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < extra ? 1 : 0)) / 10);
}

/** Vilken vecka (index) en punkt `x` ligger i, när veckorna börjar vid `left` och är `width` breda. Utanför: närmaste giltiga. */
export function weekAt(x: number, left: number, width: number, min: number, max: number) {
  if (!(width > 0)) return min;
  return Math.max(min, Math.min(max, Math.floor((x - left) / width)));
}

/**
 * Nytt spann när man drar i en kant. Kanten kan inte passera den andra kanten (minst en vecka)
 * och inte gå utanför `min`–`max`.
 */
export function dragSpan(edge: "start" | "end", first: number, last: number, target: number, min: number, max: number) {
  const t = Math.max(min, Math.min(max, target));
  return edge === "start" ? { first: Math.min(t, last), last } : { first, last: Math.max(t, first) };
}
