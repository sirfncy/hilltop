import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { serviceConfigured } from "@/lib/supabase/service";
import { validDesktopState } from "@/lib/desktopLogin";
import { GOOGLE_SCOPES } from "@/lib/google";

/**
 * Steg 3 (i webbläsaren): inte inloggad → vanliga inloggningen, som kommer tillbaka hit.
 * Inloggad → sidan där man bekräftar att det är man själv som loggar in i appen.
 */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const state = searchParams.get("state");
  if (!validDesktopState(state) || !serviceConfigured) return NextResponse.redirect(`${origin}/login?fel=google`);

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) {
    // Rakt till Googles kontoval – man har ju redan valt Google i appen.
    // Tillbaka från Google (via /auth/callback) hamnar man här igen, nu inloggad.
    const next = `/auth/desktop/browser?state=${state}`;
    const { data: oauth } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback`,
        scopes: GOOGLE_SCOPES.filter((s) => s.startsWith("https://")).join(" "),
        queryParams: { prompt: "select_account", access_type: "offline", include_granted_scopes: "true" },
      },
    });
    // Går Google inte att starta: vanliga inloggningssidan, som också kommer tillbaka hit
    const res = NextResponse.redirect(oauth?.url ?? `${origin}/login?next=${encodeURIComponent(next)}`);
    res.cookies.set("login_next", next, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 600 });
    return res;
  }

  // Inloggad: nyckeln skapas först när man själv har bekräftat på nästa sida (aldrig av en ren länk)
  return NextResponse.redirect(`${origin}/auth/desktop/bekrafta?${new URLSearchParams({ state })}`);
}
