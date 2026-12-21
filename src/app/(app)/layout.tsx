import { Suspense } from "react";
import { DesktopUpdate } from "@/components/DesktopUpdate";
import { LiftDrag } from "@/components/LiftDrag";
import { UndoBar } from "@/components/UndoBar";
import { PanelGrow } from "@/components/PanelGrow";
import { TaskPeek } from "@/components/TaskPeek";
import { AccountPrefsSync } from "@/components/AccountPrefsSync";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CloudDecoration } from "@/components/CloudDecoration";
import { RouteSkeleton } from "@/components/RouteSkeleton";
import { PageLoading } from "@/components/Spinner";
import { Sidebar } from "@/components/Sidebar";
import { CustomerSidebar } from "@/components/CustomerSidebar";
import { claudeEnabled } from "@/lib/ai/claude";
import { RightRail } from "@/components/RightRail";
import { KeyboardShortcuts } from "@/components/KeyboardShortcuts";
import { WeekGoalConfetti } from "@/components/WeekGoalConfetti";
import { getProjects, getStarredProjects } from "@/lib/data/projects";
import { getInboxUnread } from "@/lib/data/inbox";
import { isBillingManager } from "@/lib/data/billing";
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
    <div className="group/app relative isolate flex h-full flex-col overflow-hidden lg:flex-row">
      <CloudDecoration className="pointer-events-none absolute bottom-0 right-[-8%] -z-10 w-[120%] text-[var(--color-cloud)] opacity-60" />
      <Suspense fallback={<aside className="grain hidden w-60 shrink-0 border-r border-line bg-nav lg:block xl:w-64" />}>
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
      <DesktopUpdate />
      <LiftDrag />
      <UndoBar />
      <PanelGrow />
      <TaskPeek />
    </div>
  );
}

async function SidebarWithProfile() {
  await connection(); // inloggningen läses per besök, inte vid bygget
  // Stjärnmärkta projekt behöver inte profilen – de hämtas samtidigt (kunder använder dem inte, men frågan är billig)
  const starredP = getStarredProjects();
  starredP.catch(() => {});
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  // Antalet olästa hämtas vid sidan av (det kan innebära ett anrop till Gmail) – menyn väntar inte på det
  const inboxUnread = getInboxUnread();
  if (profile.user_type === "kund") {
    // Kunden får en egen, avskalad meny: bara sina projekt och projektets flikar
    const [allProjects, devAccounts, locale] = await Promise.all([getProjects(true), getDevAccounts(), getLocale()]);
    // I demoläge har demokunden bara sitt eget projekt, precis som en riktig kund
    const projects = isSupabaseConfigured ? allProjects : allProjects.filter((p) => p.id === DEMO_CUSTOMER_PROJECT_ID);
    return (
      <Providers sync={false}>
        <CustomerSidebar profile={profile} demo={!isSupabaseConfigured} projects={projects} devAccounts={devAccounts} inboxUnread={inboxUnread} locale={locale} />
      </Providers>
    );
  }
  const [starred, devAccounts, locale, canBill, hidden] = await Promise.all([starredP, getDevAccounts(), getLocale(), isBillingManager(profile), getHiddenNav(profile.id)]);
  return (
    <Providers sync={false}>
      <Sidebar starred={starred} profile={profile} canBill={canBill} hidden={hidden} demo={!isSupabaseConfigured} devAccounts={devAccounts} inboxUnread={inboxUnread} locale={locale} />
    </Providers>
  );
}

/** Verktygsraden och anteckningspanelen till höger. Kunder får bara Sök och Skapa, inga anteckningar eller tid. */
async function RailWithProfile() {
  await connection();
  const [profile, claude] = await Promise.all([getCurrentProfile(), claudeEnabled()]);
  if (!profile) return null;
  return (
    <Providers sync={false}>
      <RightRail meId={profile.id} role={profile.role} customer={profile.user_type === "kund"} claude={claude} />
      {/* Kortkommandon för hela appen – "?" visar listan */}
      <KeyboardShortcuts customer={profile.user_type === "kund"} />
      {/* Konfetti när veckans tid är registrerad – kunder rapporterar ingen tid */}
      {profile.user_type !== "kund" && <WeekGoalConfetti />}
      {/* Utseende och språk följer kontot */}
      {isSupabaseConfigured && <AccountPrefsSync profile={profile} />}
    </Providers>
  );
}

/** Användarens tidszon och språk till alla klientkomponenter (useTimeZone, useLocale, useT). */
async function WithTimeZone({ children }: { children: React.ReactNode }) {
  await connection();
  return <Providers>{children}</Providers>;
}

/**
 * Språk och tidszon för klientkomponenterna under – samma omslag för meny, innehåll och verktygsrad.
 * `sync` styr om webbläsarens tidszon ska sparas (görs bara en gång, av innehållet).
 */
async function Providers({ sync = true, children }: { sync?: boolean; children: React.ReactNode }) {
  const [locale, timeZone] = await Promise.all([getLocale(), getTimeZone()]);
  return (
    <LocaleProvider locale={locale}>
      <TimeZoneProvider timeZone={timeZone} sync={sync}>
        {children}
      </TimeZoneProvider>
    </LocaleProvider>
  );
}

/**
 * Menyval som admin har dolt för personen. Läses för sig (inte i profilen) så att menyn fungerar
 * som vanligt även innan databasändringen för menyval är körd.
 */
async function getHiddenNav(userId: string): Promise<string[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("hidden_nav").eq("id", userId).maybeSingle();
  if (error) return [];
  return (data?.hidden_nav as string[] | null) ?? [];
}

/** Konton för kontoväxlaren: i demoläge de tre demorollerna, annars (bara lokal utveckling) riktiga konton. */
async function getDevAccounts(): Promise<Profile[] | null> {
  if (!isSupabaseConfigured) return DEMO_PERSONAS;
  if (!devSwitcherEnabled) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, email, role").order("role").order("full_name");
  return (data ?? []) as Profile[];
}
