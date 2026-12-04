import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Sidebar } from "@/components/Sidebar";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import { devSwitcherEnabled } from "@/lib/dev/admin";
import type { Profile } from "@/lib/types";

/**
 * Gemensam ram för alla inloggade sidor: sidomeny + innehåll.
 * Delar som läser inloggning/data ligger i <Suspense> så att ramen visas direkt.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex h-full flex-col md:flex-row">
      <Suspense fallback={<aside className="grain hidden w-60 shrink-0 border-r border-line bg-nav md:block xl:w-64" />}>
        <SidebarWithProfile />
      </Suspense>
      <main className="min-w-0 flex-1 overflow-auto">
        <Suspense fallback={<div className="page text-muted">Laddar…</div>}>{children}</Suspense>
      </main>
    </div>
  );
}

async function SidebarWithProfile() {
  await connection(); // inloggningen läses per besök, inte vid bygget
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  return <Sidebar profile={profile} demo={!isSupabaseConfigured} devAccounts={await getDevAccounts()} />;
}

/** Konton för kontoväxlaren – bara under lokal utveckling. */
async function getDevAccounts() {
  if (!devSwitcherEnabled) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, full_name, email, role").order("role").order("full_name");
  return (data ?? []) as Profile[];
}
