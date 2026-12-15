import { NextResponse, type NextRequest } from "next/server";
import { exchangeFortnoxCode, fortnoxCompanyInfo, FortnoxError, revokeFortnox, saveFortnoxConnection } from "@/lib/fortnox";
import { getCurrentProfile } from "@/lib/auth";

/** Fortnox skickar tillbaka hit efter godkännande. Sparar kopplingen och går tillbaka till Fakturering. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const done = (result: string) => {
    const back = new URL("/fakturering", request.url);
    back.searchParams.set("fortnox", result);
    const res = NextResponse.redirect(back);
    res.cookies.delete({ name: "fortnox_oauth_state", path: "/api/fortnox" });
    return res;
  };

  const error = url.searchParams.get("error");
  if (error) return done(error === "error_missing_license" || error === "error_missing_app_license" ? "licens" : "avbrutet");
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (!code || !state || state !== request.cookies.get("fortnox_oauth_state")?.value) return done("fel");

  const profile = await getCurrentProfile();
  if (!profile) return NextResponse.redirect(new URL("/login", request.url));
  if (profile.role !== "admin") return done("behorighet");

  const token = await exchangeFortnoxCode(code, url.origin).catch(() => null);
  if (!token?.access_token || !token.refresh_token) return done("fel");
  try {
    const info = await fortnoxCompanyInfo(token.access_token);
    await saveFortnoxConnection(token, info, profile.id);
  } catch (e) {
    console.error("fortnox callback:", e instanceof Error ? e.message : e);
    await revokeFortnox(token.refresh_token);
    return done(e instanceof FortnoxError && e.code === 2001101 ? "licens" : "fel");
  }
  return done("kopplad");
}
