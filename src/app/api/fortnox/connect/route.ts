import { NextResponse, type NextRequest } from "next/server";
import { fortnoxAuthUrl, fortnoxConfigured } from "@/lib/fortnox";
import { getCurrentProfile } from "@/lib/auth";

/** Startar Fortnox-kopplingen (bara admin): skickar vidare till Fortnox godkännandesida. */
export async function GET(request: NextRequest) {
  const back = new URL("/fakturering", request.url);
  if (!fortnoxConfigured) {
    back.searchParams.set("fortnox", "saknar-nycklar");
    return NextResponse.redirect(back);
  }
  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.redirect(new URL("/login", request.url));
  if (profile.role !== "admin") {
    back.searchParams.set("fortnox", "behorighet");
    return NextResponse.redirect(back);
  }
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(fortnoxAuthUrl(request.nextUrl.origin, state));
  res.cookies.set("fortnox_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/fortnox",
    maxAge: 600,
  });
  return res;
}
