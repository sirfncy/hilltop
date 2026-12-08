import { connection } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { getStats, parseStatsParams } from "@/lib/data/stats";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";

// Text som börjar med = + - @ kan köras som formel i Excel – ett inledande ' gör den till ren text
const esc = (raw: string) => {
  const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};
const num = (h: number) => String(Math.round(h * 100) / 100).replace(".", ",");

export async function GET(req: Request) {
  await connection();
  const profile = await getCurrentProfile();
  if (!profile || !["admin", "projektledare", "ekonomi"].includes(profile.role)) return new Response("Ingen behörighet", { status: 403 });
  const today = todayDateInTz(await getTimeZone());
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { period, person } = parseStatsParams(sp, today);
  const rows = (await getStats(period, person, today)).sort((a, b) => a.name.localeCompare(b.name, "sv"));
  const lines = [
    ["Projekt", "Delprojekt", "Kod", "Planerat (h)", "Arbetstimmar (h)"],
    ...rows.flatMap((r) => [
      [r.name, "", r.code ?? "", num(r.planned), num(r.worked)],
      ...r.subs.map((x) => [r.name, x.name, r.code ?? "", "", num(x.worked)]),
    ]),
    ["Totalt", "", "", num(rows.reduce((s, r) => s + r.planned, 0)), num(rows.reduce((s, r) => s + r.worked, 0))],
  ];
  // BOM + semikolon så att Excel på svenska öppnar filen rätt
  const body = "﻿" + lines.map((l) => l.map(esc).join(";")).join("\r\n") + "\r\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="statistik-${period.view}-${period.from}${person ? "-person" : ""}.csv"`,
    },
  });
}
