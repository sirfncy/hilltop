import { Suspense } from "react";
import { connection } from "next/server";
import { PageHeader } from "@/components/PageHeader";
import { ListSkeleton } from "@/components/Skeletons";
import { Notice } from "@/components/Notice";
import { getCurrentProfile } from "@/lib/auth";
import { getT } from "@/lib/locale";
import { getPeople } from "@/lib/data/people";
import { getProspects } from "@/lib/data/prospects";
import { getTimeZone } from "@/lib/timezone-server";
import { todayInTz } from "@/lib/timezone";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { ProspectBoard } from "./ProspectBoard";

export const metadata = { title: "Prospekt · Hilltop" };

export default function Page({ searchParams }: PageProps<"/prospekt">) {
  return (
    <div className="page flex min-h-full flex-col">
      <Suspense fallback={<ListSkeleton />}>
        <Prospects searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Prospekt: företag vi vill göra till kunder. Alla anställda ser alla; kunder ser inget. */
async function Prospects({ searchParams }: Pick<PageProps<"/prospekt">, "searchParams">) {
  await connection(); // "idag" räknas per besök, inte vid bygget
  const [profile, tr, tz, params] = await Promise.all([getCurrentProfile(), getT(), getTimeZone(), searchParams]);
  if (!profile || profile.user_type === "kund") {
    return (
      <>
        <PageHeader title={tr("Prospekt")} />
        <p className="text-sm text-muted">{tr("Prospekt finns bara för anställda.")}</p>
      </>
    );
  }
  const [prospects, people] = await Promise.all([getProspects(), getPeople()]);
  if (!prospects) {
    return (
      <>
        <PageHeader title={tr("Prospekt")} />
        <Notice tone="warning" title={tr("Prospekten kunde inte hämtas")}>
          {tr("Har databasändringen för prospekt körts? Den finns i supabase/migrations.")}
        </Notice>
      </>
    );
  }
  const open = typeof params.prospekt === "string" && prospects.some((p) => p.id === params.prospekt) ? params.prospekt : null;
  return (
    <ProspectBoard
      prospects={prospects}
      people={people}
      meId={profile.id}
      isAdmin={profile.role === "admin"}
      today={todayInTz(tz)}
      demo={!isSupabaseConfigured}
      initialOpen={open}
    />
  );
}
