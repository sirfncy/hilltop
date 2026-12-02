import { NextResponse, type NextRequest } from "next/server";
import { authUrl, DIRECTORY_SCOPE, googleConfigured } from "@/lib/google";
import { createClient } from "@/lib/supabase/server";

/** Startar kopplingen: skickar användaren till Googles godkännandesida. */
export async function GET(request: NextRequest) {
  const back = new URL("/installningar", request.url);
  if (!googleConfigured) {
    back.searchParams.set("google", "saknar-nycklar");
    return NextResponse.redirect(back);
  }
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.redirect(new URL("/login", request.url));

  // ?rum=1: be även om att få läsa organisationens rumskatalog (admin) och hämta rummen direkt efteråt
  const rooms = request.nextUrl.searchParams.get("rum") === "1";
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(authUrl(request.nextUrl.origin, state, rooms ? [DIRECTORY_SCOPE] : []));
  res.cookies.set("google_oauth_state", rooms ? `${state}|rum` : state, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/google",
    maxAge: 600,
  });
  return res;
}
