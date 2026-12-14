import { Suspense } from "react";
import { AllocationSkeleton } from "@/components/Skeletons";
import { connection } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { getAllocationView } from "@/lib/data/allocation";
import { AllocationGrid } from "./AllocationGrid";
import { getTimeZone } from "@/lib/timezone-server";
import { todayDateInTz } from "@/lib/timezone";
import { getLocale } from "@/lib/locale";

export const metadata = { title: "Allokering & Prognosering · Hilltop" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page"><AllocationSkeleton /></div>}>
      <Allocation />
    </Suspense>
  );
}

async function Allocation() {
  await connection(); // "denna vecka" räknas vid varje besök
  const profile = await getCurrentProfile();
  const isAdmin = profile?.role === "admin";
  // Admin/projektledare planerar allokering; medarbetare och ekonomi ser bara
  const canManage = isAdmin || profile?.role === "projektledare";
  // Admin ser allas allokering, andra bara sin egen
  const view = await getAllocationView(
    todayDateInTz(await getTimeZone()),
    isAdmin ? null : (profile?.id ?? "00000000-0000-0000-0000-000000000000"),
    await getLocale(),
  );
  return <AllocationGrid view={view} isAdmin={isAdmin} canManage={canManage} />;
}
