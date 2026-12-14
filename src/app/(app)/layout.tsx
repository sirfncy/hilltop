import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CloudDecoration } from "@/components/CloudDecoration";
import { RouteSkeleton } from "@/components/RouteSkeleton";
import { PageLoading } from "@/components/Spinner";
import { Sidebar } from "@/components/Sidebar";
import { CustomerSidebar } from "@/components/CustomerSidebar";
import { RightRail } from "@/components/RightRail";
import { getProjects, getStarredProjects } from "@/lib/data/projects";
import { getInboxUnread } from "@/lib/data/inbox";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { getLocale } from "@/lib/locale";
import { getTimeZone } from "@/lib/timezone-server";
import { TimeZoneProvider } from "@/components/TimeZoneProvider";
import { LocaleProvider } from "@/components/LocaleProvider";
import { devSwitcherEnabled } from "@/lib/dev/admin";
import { DEMO_CUSTOMER_PROJECT_ID, DEMO_PERSONAS } from "@/lib/dev/demoPersona";
import type { Profile } from "@/lib/types";

/**
 * Gemensam ram för alla inloggade sidor: sidomeny + innehåll.
 * Delar som läser inloggning/data ligger i <Suspense> så att ramen visas direkt.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="group/app relative isolate flex h-full flex-col overflow-hidden md:flex-row">
      <CloudDecoration className="pointer-events-none absolute bottom-0 right-[-8%] -z-10 w-[120%] text-[var(--color-cloud)] opacity-60" />
      <Suspense fallback={<aside className="grain hidden w-60 shrink-0 border-r border-line bg-nav md:block xl:w-64" />}>
        <SidebarWithProfile />
      </Suspense>
      <main className="relative z-10 min-w-0 flex-1 overflow-auto group-has-[[data-page-loading]]/app:pointer-events-none [&>:not([data-route-spinner])]:transition-opacity [&>:not([data-route-spinner])]:duration-150 group-has-[[data-page-loading]]/app:[&>:not([data-route-spinner])]:opacity-40">
        <PageLoading />
        <Suspense fallback={<RouteSkeleton />}>
          <WithTimeZone>{children}</WithTimeZone>
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <RailWithProfile />
      </Suspense>
    </div>
  );
}

async function SidebarWithProfile() {
  await connection(); // inloggningen läses per besök, inte vid bygget
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.user_type === "kund") {
    // Kunden får en egen, avskalad meny: bara sina projekt och projektets flikar
    let projects = await getProjects(true);
    // I demoläge har demokunden bara sitt eget projekt, precis som en riktig kund
    if (!isSupabaseConfigured) projects = projects.filter((p) => p.id === DEMO_CUSTOMER_PROJECT_ID);
    return (
      <LocaleProvider locale={await getLocale()}>
      <TimeZoneProvider timeZone={await getTimeZone()} sync={false}>
        <CustomerSidebar profile={profile} demo={!isSupabaseConfigured} projects={projects} devAccounts={await getDevAccounts()} inboxUnread={await getInboxUnread()} locale={await getLocale()} />
      </TimeZoneProvider>
      </LocaleProvider>
    );
  }
  return (
    <LocaleProvider locale={await getLocale()}>
    <TimeZoneProvider timeZone={await getTimeZone()} sync={false}>
      <Sidebar starred={await getStarredProjects()} profile={profile} demo={!isSupabaseConfigured} devAccounts={await getDevAccounts()} inboxUnread={await getInboxUnread()} locale={await getLocale()} />
    </TimeZoneProvider>
    </LocaleProvider>
  );
}

/** Verktygsraden och anteckningspanelen till höger. Kunder får bara Sök och Skapa, inga anteckningar eller tid. */
async function RailWithProfile() {
  await connection();
  const profile = await getCurrentProfile();
  if (!profile) return null;
  return (
    <LocaleProvider locale={await getLocale()}>
      <TimeZoneProvider timeZone={await getTimeZone()} sync={false}>
        <RightRail meId={profile.id} role={profile.role} customer={profile.user_type === "kund"} />
      </TimeZoneProvider>
    </LocaleProvider>
  );
}

/** Användarens tidszon och språk till alla klientkomponenter (useTimeZone, useLocale, useT). */
async function WithTimeZone({ children }: { children: React.ReactNode }) {
  await connection();
  return (
    <LocaleProvider locale={await getLocale()}>
      <TimeZoneProvider timeZone={await getTimeZone()}>{children}</TimeZoneProvider>
    </LocaleProvider>
  );
}

/** Konton för kontoväxlaren: i demoläge de tre demorollerna, annars (bara lokal utveckling) riktiga konton. */
async function getDevAccounts(): Promise<Profile[] | null> {
  if (!isSupabaseConfigured) return DEMO_PERSONAS;
  if (!devSwitcherEnabled) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, email, role").order("role").order("full_name");
  return (data ?? []) as Profile[];
}
