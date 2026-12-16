import { Suspense, type ReactNode } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { redirect } from "next/navigation";
import { SupportSkeleton } from "@/components/Skeletons";
import { getCurrentProfile } from "@/lib/auth";
import { getSupportDashboard } from "@/lib/data/support";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { SupportDesk } from "./SupportDesk";

export const metadata = { title: "Support · Hilltop" };

export default function Page() {
  return (
    <div className="page">
      <Suspense fallback={<SupportSkeleton />}>
        <Support />
      </Suspense>
    </div>
  );
}

async function Support() {
  const { redirectTo, page } = await SupportContent();
  if (redirectTo) redirect(redirectTo);
  return page;
}

/**
 * Support. Privat cache: kan förhämtas när man för musen över Support i menyn.
 * Omdirigeringen görs utanför cachen, så här lämnas bara adressen tillbaka.
 */
async function SupportContent(): Promise<{ redirectTo?: string; page?: ReactNode }> {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(renderSupport);
}

async function renderSupport(): Promise<{ redirectTo?: string; page?: ReactNode }> {
  const [me, tz] = await Promise.all([getCurrentProfile(), getTimeZone()]);
  if (!me) return { redirectTo: "/login" };
  // Kunder har sin support inne i projektet
  if (me.user_type === "kund") return { redirectTo: "/projekt" };
  const todayISO = todayInTz(tz);
  const data = await getSupportDashboard(todayISO);
  return {
    page: (
      <SupportDesk
        data={data}
        meId={me.id}
        todayISO={todayISO}
        canSchedule={me.role === "admin"}
        isAdmin={me.role === "admin"}
      />
    ),
  };
}
