import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/Sidebar";
import { getCurrentProfile } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * Gemensam ram för alla inloggade sidor: sidomeny + innehåll.
 * Delar som läser inloggning/data ligger i <Suspense> så att ramen visas direkt.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex h-full">
      <Suspense fallback={<aside className="w-56 shrink-0 border-r border-line bg-surface" />}>
        <SidebarWithProfile />
      </Suspense>
      <main className="min-w-0 flex-1 overflow-auto">
        <Suspense fallback={<div className="px-10 py-10 text-muted">Laddar…</div>}>{children}</Suspense>
      </main>
    </div>
  );
}

async function SidebarWithProfile() {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  return <Sidebar profile={profile} demo={!isSupabaseConfigured} />;
}
