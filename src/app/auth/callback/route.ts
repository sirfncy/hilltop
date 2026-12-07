import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { safeNext } from "@/lib/mcp/oauth";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";

/**
 * Hit kommer man tillbaka från Google. Bara inbjudna får komma in:
 * ett konto som skapades nyss via Google utan inbjudan tas bort igen.
 * (Stäng också av "Allow new users to sign up" i Supabase, så stoppas det redan där.)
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
    if (serviceConfigured) await createServiceClient().auth.admin.deleteUser(user.id);
    return fail("inte_inbjuden");
  }

  const jar = await cookies();
  const next = safeNext(jar.get("login_next")?.value);
  jar.delete("login_next");
  return NextResponse.redirect(`${origin}${next ?? "/veckoplan"}`);
}
