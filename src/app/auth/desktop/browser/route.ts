import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { DESKTOP_DEEP_LINK, validDesktopState } from "@/lib/desktopLogin";

/**
 * Steg 3 (i webbläsaren): inte inloggad → vanliga inloggningen, som kommer tillbaka hit.
 * Inloggad → en engångsnyckel för samma konto skickas till appen (hilltop://auth).
 */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const state = searchParams.get("state");
  if (!validDesktopState(state) || !serviceConfigured) return NextResponse.redirect(`${origin}/login?fel=google`);

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email) {
    const next = `/auth/desktop/browser?state=${state}`;
    return NextResponse.redirect(`${origin}/login?next=${encodeURIComponent(next)}`);
  }

  // Engångsnyckel för kontot (skickas inte som mejl – används bara av appen, och bara en gång)
  const { data: link, error } = await createServiceClient().auth.admin.generateLink({ type: "magiclink", email: data.user.email });
  const token = link?.properties?.hashed_token;
  if (error || !token) {
    console.error("auth/desktop/browser:", error?.message);
    return NextResponse.redirect(`${origin}/login?fel=google`);
  }
  const to = `${DESKTOP_DEEP_LINK}?${new URLSearchParams({ token_hash: token, state })}`;
  return NextResponse.redirect(`${origin}/auth/desktop/klart?${new URLSearchParams({ to })}`);
}
