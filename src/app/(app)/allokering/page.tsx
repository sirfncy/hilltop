import { Suspense } from "react";
import { AllocationSkeleton } from "@/components/Skeletons";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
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

/** Allokering. Privat cache: kan förhämtas när man för musen över Allokering i menyn. */
async function Allocation() {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(renderAllocation);
}

async function renderAllocation() {
  // Inloggning, tidszon ("denna vecka") och språk hämtas samtidigt
  const [profile, tz, locale] = await Promise.all([getCurrentProfile(), getTimeZone(), getLocale()]);
  const isAdmin = profile?.role === "admin";
  // Admin/projektledare planerar allokering; medarbetare ser bara
  const canManage = isAdmin || profile?.role === "projektledare";
  // Admin ser allas allokering, andra bara sin egen
  const view = await getAllocationView(todayDateInTz(tz), isAdmin ? null : (profile?.id ?? "00000000-0000-0000-0000-000000000000"), locale);
  return <AllocationGrid view={view} isAdmin={isAdmin} canManage={canManage} />;
}
