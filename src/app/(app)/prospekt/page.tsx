import { Suspense } from "react";
import { cacheLife } from "next/cache";
import { PRIVATE_PAGE, inPrivateScope } from "@/lib/privateCache";
import { PageHeader } from "@/components/PageHeader";
import { ProspectsSkeleton } from "@/components/Skeletons";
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
      <Suspense fallback={<ProspectsSkeleton />}>
        <Prospects searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Prospects({ searchParams }: Pick<PageProps<"/prospekt">, "searchParams">) {
  const { prospekt } = await searchParams;
  return <ProspectsContent open={typeof prospekt === "string" ? prospekt : null} />;
}

/** Prospekt. Privat cache: kan förhämtas när man för musen över Prospekt i menyn. */
async function ProspectsContent({ open }: { open: string | null }) {
  "use cache: private";
  cacheLife(PRIVATE_PAGE);
  return inPrivateScope(() => renderProspects(open));
}

/** Prospekt: företag vi vill göra till kunder. Alla anställda ser alla; kunder ser inget. */
async function renderProspects(openParam: string | null) {
  // Allt hämtas samtidigt. Kunder får inga prospekt av databasen ändå, så det kostar inget att fråga direkt.
  const [profile, tr, tz, prospects, people] = await Promise.all([getCurrentProfile(), getT(), getTimeZone(), getProspects(), getPeople()]);
  if (!profile || profile.user_type === "kund") {
    return (
      <>
        <PageHeader title={tr("Prospekt")} />
        <p className="text-sm text-muted">{tr("Prospekt finns bara för anställda.")}</p>
      </>
    );
  }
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
  const open = openParam && prospects.some((p) => p.id === openParam) ? openParam : null;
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
