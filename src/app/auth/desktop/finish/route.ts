import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { DESKTOP_LOGIN_MINUTES, DESKTOP_STATE_COOKIE, validDesktopState } from "@/lib/desktopLogin";
import { desktopStateHash } from "@/lib/desktopLoginServer";

/** Steg 4 (i appen): koden måste vara appens egen. Den hämtar engångsnyckeln från servern, som loggar in appen. */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const state = searchParams.get("state");
  const proof = searchParams.get("proof");
  const jar = await cookies();
  const mine = jar.get(DESKTOP_STATE_COOKIE)?.value;
  jar.delete({ name: DESKTOP_STATE_COOKIE, path: "/auth/desktop" });
  if (!validDesktopState(state) || state !== mine || !validDesktopState(proof) || !serviceConfigured) return NextResponse.redirect(`${origin}/login?fel=google`);

  // Nyckeln hämtas och tas bort i samma steg, så den kan bara användas en gång
  const { data: rows } = await createServiceClient()
    .from("desktop_logins")
    .delete()
    .eq("state_hash", desktopStateHash(state))
    .eq("proof_hash", desktopStateHash(proof))
    .gt("created_at", new Date(Date.now() - DESKTOP_LOGIN_MINUTES * 60_000).toISOString())
    .select("token_hash");
  const tokenHash = rows?.[0]?.token_hash as string | undefined;
  if (!tokenHash) return NextResponse.redirect(`${origin}/login?fel=google`);

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
  if (error) {
    console.error("auth/desktop/finish:", error.message);
    return NextResponse.redirect(`${origin}/login?fel=google`);
  }
  return NextResponse.redirect(`${origin}/inbox`);
}
