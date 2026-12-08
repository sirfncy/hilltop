import { NextResponse, type NextRequest } from "next/server";
import { emailFromIdToken, exchangeCode, revokeToken } from "@/lib/google";
import { createClient } from "@/lib/supabase/server";
import { encryptSecret } from "@/lib/crypto";
import { syncRooms } from "@/lib/rooms";

/** Google skickar tillbaka hit efter godkännande. Sparar kopplingen och går till inställningar. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const done = (result: string) => {
    const back = new URL("/installningar", request.url);
    back.searchParams.set("google", result);
    const res = NextResponse.redirect(back);
    res.cookies.delete({ name: "google_oauth_state", path: "/api/google" });
    return res;
  };

  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (url.searchParams.get("error")) return done("avbrutet");
  const [expected, wanted] = (request.cookies.get("google_oauth_state")?.value ?? "").split("|");
  if (!code || !state || state !== expected) return done("fel");

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.redirect(new URL("/login", request.url));

  const token = await exchangeCode(code, url.origin);
  if (!token.refresh_token) {
    if (token.access_token) await revokeToken(token.access_token);
    return done("fel");
  }
  if (!token.scope?.includes("calendar.readonly")) {
    await revokeToken(token.refresh_token);
    return done("saknar-kalender");
  }

  const { error } = await supabase.from("google_connections").upsert({
    user_id: auth.user.id,
    google_email: emailFromIdToken(token.id_token),
    refresh_token: encryptSecret(token.refresh_token),
    scopes: token.scope,
    connected_at: new Date().toISOString(),
  });
  if (error) {
    console.error("google_connections:", error.message);
    return done("fel");
  }
  if (wanted?.startsWith("drive:")) {
    const projectId = wanted.slice(6);
    const back = new URL(/^[0-9a-f-]{36}$/.test(projectId) ? `/projekt/${projectId}?flik=dokument` : "/installningar", request.url);
    const res = NextResponse.redirect(back);
    res.cookies.delete({ name: "google_oauth_state", path: "/api/google" });
    return res;
  }
  if (wanted === "rum") {
    const res = await syncRooms(supabase, auth.user.id);
    return done(res.error ? (res.error === "no_access" ? "rum-behorighet" : "rum-fel") : "rum-hamtade");
  }
  return done("kopplad");
}
