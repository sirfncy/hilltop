import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { safeNext } from "@/lib/mcp/oauth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { encryptSecret } from "@/lib/crypto";
import { GOOGLE_SCOPES } from "@/lib/google";

/**
 * Hit kommer man tillbaka från Google. Bara inbjudna får komma in:
 * ett konto som skapades nyss via Google utan inbjudan tas bort igen.
 * (Stäng också av "Allow new users to sign up" i Supabase, så stoppas det redan där.)
 *
 * Inloggningen bad samtidigt om kalender och mejl (se login/actions.ts), så sessionen kan
 * innehålla Googles egen refresh-token (provider_refresh_token) – bara första gången någon
 * godkänner. Den sparar vi direkt här, så ingen separat "koppla Google" behövs i Inställningar.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const fail = (reason: string) => NextResponse.redirect(`${origin}/login?fel=${reason}`);
  if (!code) return fail(searchParams.get("error") === "access_denied" ? "inte_inbjuden" : "google");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return fail("google");

  const user = data.user;
  const hasEmailLogin = user.identities?.some((i) => i.provider === "email") ?? false;
  if (!user.invited_at && !hasEmailLogin) {
    await supabase.auth.signOut();
    // Bara ett konto som skapades av just den här inloggningen städas bort – aldrig ett som funnits sedan tidigare
    const justCreated = Date.now() - new Date(user.created_at).getTime() < 5 * 60 * 1000;
    if (serviceConfigured && justCreated) await createServiceClient().auth.admin.deleteUser(user.id);
    return fail("inte_inbjuden");
  }

  const refreshToken = data.session?.provider_refresh_token;
  // Kalender och mejl används bara av teamet: en kunds Google-nyckel sparas aldrig
  const { data: profile } = refreshToken ? await supabase.from("profiles").select("user_type").eq("id", user.id).maybeSingle() : { data: null };
  if (refreshToken && profile && profile.user_type !== "kund") {
    // Går kopplingen inte att spara (t.ex. saknad krypteringsnyckel) ska inloggningen ändå gå igenom
    try {
      const { error: connError } = await supabase.from("google_connections").upsert({
        user_id: user.id,
        google_email: user.email ?? null,
        refresh_token: encryptSecret(refreshToken),
        scopes: GOOGLE_SCOPES.join(" "),
        connected_at: new Date().toISOString(),
      });
      if (connError) console.error("auth/callback google_connections:", connError.message);
    } catch (e) {
      console.error("auth/callback google_connections:", e instanceof Error ? e.message : e);
    }
  }

  const jar = await cookies();
  const next = safeNext(jar.get("login_next")?.value);
  jar.delete("login_next");
  return NextResponse.redirect(`${origin}${next ?? "/inbox"}`);
}
