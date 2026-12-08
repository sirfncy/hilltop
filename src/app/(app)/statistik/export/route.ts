import { connection } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { getRevenue, getStats, parseStatsParams } from "@/lib/data/stats";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { getT } from "@/lib/locale";

// Text som börjar med = + - @ kan köras som formel i Excel – ett inledande ' gör den till ren text
const esc = (raw: string) => {
  const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
const num = (h: number) => String(Math.round(h * 100) / 100).replace(".", ",");

export async function GET(req: Request) {
  await connection();
  const tr = await getT();
  const profile = await getCurrentProfile();
  if (!profile || !["admin", "projektledare", "ekonomi"].includes(profile.role)) return new Response(tr("Ingen behörighet"), { status: 403 });
  const today = todayDateInTz(await getTimeZone());
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { period, person, tab } = parseStatsParams(sp, today);
  const file = (lines: string[][]) => {
    // BOM + semikolon så att Excel på svenska öppnar filen rätt
    const body = "\uFEFF" + lines.map((l) => l.map(esc).join(";")).join("\r\n") + "\r\n";
    return new Response(body, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${tab === "intakter" ? "intakter" : "statistik"}-${period.view}-${period.from}${person ? "-person" : ""}.csv"`,
      },
    });
  };
  if (tab === "intakter") {
    const rev = (await getRevenue(period, person)).sort((a, b) => a.name.localeCompare(b.name, "sv"));
    return file([
      [tr("Projekt"), tr("Kod"), tr("Debiterbara timmar"), tr("Timpris (kr)"), tr("Intäkt (kr)")],
      ...rev.map((r) => [r.name, r.code ?? "", num(r.hours), r.rate == null ? "" : num(r.rate), num(r.amount)]),
      [tr("Totalt"), "", num(rev.reduce((s, r) => s + r.hours, 0)), "", num(rev.reduce((s, r) => s + r.amount, 0))],
    ]);
  }
  const rows = (await getStats(period, person, today)).sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const lines = [
    [tr("Projekt"), tr("Delprojekt"), tr("Kod"), tr("Planerat (h)"), tr("Arbetstimmar (h)")],
    ...rows.flatMap((r) => [
      [r.name, "", r.code ?? "", num(r.planned), num(r.worked)],
      ...r.subs.map((x) => [r.name, tr(x.name), r.code ?? "", "", num(x.worked)]),
    ]),
    [tr("Totalt"), "", "", num(rows.reduce((s, r) => s + r.planned, 0)), num(rows.reduce((s, r) => s + r.worked, 0))],
  ];
  return file(lines);
}
