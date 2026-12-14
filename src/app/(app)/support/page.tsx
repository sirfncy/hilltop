import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { StatsSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getSupportDashboard } from "@/lib/data/support";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { SupportDesk } from "./SupportDesk";

export const metadata = { title: "Support · Hilltop" };

export default function Page() {
  return (
    <div className="page">
      <Suspense fallback={<StatsSkeleton />}>
        <Support />
      </Suspense>
    </div>
  );
}

async function Support() {
  await connection();
  const me = await getCurrentProfile();
  if (!me) redirect("/login");
  // Kunder har sin support inne i projektet
  if (me.user_type === "kund") redirect("/projekt");
  const todayISO = todayInTz(await getTimeZone());
  const data = await getSupportDashboard(todayISO);
  return (
    <SupportDesk
      data={data}
      meId={me.id}
      todayISO={todayISO}
      canSchedule={me.role === "admin" || me.role === "projektledare"}
      isAdmin={me.role === "admin"}
    />
  );
}
