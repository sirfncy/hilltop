import { NextResponse, type NextRequest } from "next/server";
import { authUrl, DIRECTORY_SCOPE, DRIVE_SCOPE, googleConfigured } from "@/lib/google";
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
  // Kopplingen (kalender, mejl, Drive) är för teamet – kunder ska aldrig bli ombedda att dela sitt Google-konto
  const { data: me } = await supabase.from("profiles").select("user_type").eq("id", data.user.id).maybeSingle();
  if (me?.user_type === "kund") return NextResponse.redirect(back);

  // ?rum=1: be även om att få läsa organisationens rumskatalog (admin) och hämta rummen direkt efteråt
  const rooms = request.nextUrl.searchParams.get("rum") === "1";
  // ?drive=<projekt-id>: be även om att få läsa Google Drive och gå tillbaka till projektets dokument
  const driveProject = request.nextUrl.searchParams.get("drive");
  const drive = driveProject && /^[0-9a-f-]{36}$/.test(driveProject) ? driveProject : null;
  const state = crypto.randomUUID();
  const scopes = rooms ? [DIRECTORY_SCOPE] : drive ? [DRIVE_SCOPE] : [];
  const res = NextResponse.redirect(authUrl(request.nextUrl.origin, state, scopes));
  res.cookies.set("google_oauth_state", rooms ? `${state}|rum` : drive ? `${state}|drive:${drive}` : state, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/google",
    maxAge: 600,
  });
  return res;
}
