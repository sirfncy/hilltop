import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getT } from "@/lib/locale";
import { approveDesktopLogin } from "@/lib/actions/desktopLogin";
import { desktopLoginCode, validDesktopState } from "@/lib/desktopLogin";
import { AuthShell } from "../AuthShell";

export const metadata = { title: "Logga in i appen · Hilltop" };

/**
 * Steg 3a (i webbläsaren): du bekräftar själv att appen ska loggas in som dig. Kontrollkoden är
 * samma som appen visar – stämmer den inte är det någon annans inloggning, och då ska man avbryta.
 */
export default function DesktopConfirmPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  return (
    <AuthShell>
      <Suspense>
        <Confirm searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Confirm({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const [{ state = null }, tr] = await Promise.all([searchParams, getT()]);
  if (!validDesktopState(state) || !isSupabaseConfigured) redirect("/login?fel=google");
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  // Inte inloggad längre: tillbaka till steget som loggar in och kommer hit igen
  if (!data.user?.email) redirect(`/auth/desktop/browser?${new URLSearchParams({ state })}`);

  return (
    <form action={approveDesktopLogin.bind(null, state)}>
      <p className="font-medium text-ink">{tr("Logga in i Hilltop-appen?")}</p>
      <p className="mt-2 break-words text-sm text-ink-2">{tr("Appen loggas in som {email}.", { email: data.user.email })}</p>
      <p className="mt-6 text-xs font-medium text-muted">{tr("Kontrollkod")}</p>
      <p className="mt-1 font-display text-3xl font-medium tracking-[0.2em] text-ink tabular-nums">{desktopLoginCode(state)}</p>
      <p className="mt-3 text-sm text-ink-2">{tr("Fortsätt bara om appen visar samma kod och du själv nyss tryckte på Logga in där.")}</p>
      <div className="mt-6 flex justify-center gap-2">
        <button type="submit" className="h-[38px] rounded-lg bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary-hover">
          {tr("Logga in i appen")}
        </button>
        <Link href="/" className="inline-flex h-[38px] items-center rounded-lg px-4 text-sm text-muted hover:bg-subtle hover:text-ink">
          {tr("Avbryt")}
        </Link>
      </div>
    </form>
  );
}
