import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { DESKTOP_STATE_COOKIE, validDesktopState } from "@/lib/desktopLogin";

/** Steg 4 (i Mac-appen): koden måste vara appens egen, och engångsnyckeln loggar in appen. */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const state = searchParams.get("state");
  const tokenHash = searchParams.get("token_hash");
  const jar = await cookies();
  const mine = jar.get(DESKTOP_STATE_COOKIE)?.value;
  jar.delete({ name: DESKTOP_STATE_COOKIE, path: "/auth/desktop" });
  if (!validDesktopState(state) || state !== mine || !tokenHash) return NextResponse.redirect(`${origin}/login?fel=google`);

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
  if (error) {
    console.error("auth/desktop/finish:", error.message);
    return NextResponse.redirect(`${origin}/login?fel=google`);
  }
  return NextResponse.redirect(`${origin}/inbox`);
}
