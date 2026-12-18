import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./config";

// /api/mcp, /api/oauth, /.well-known, och /api/cron kollar själva nyckel/signatur (ingen inloggning via cookie)
const PUBLIC_PATHS = ["/login", "/auth", "/api/mcp", "/api/oauth", "/.well-known", "/api/cron", "/api/github/webhook", "/download"];

/** Förnyar inloggningen och skickar utloggade användare till /login. */
export async function updateSession(request: NextRequest) {
  if (!isSupabaseConfigured) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const isPublic = PUBLIC_PATHS.some((p) => request.nextUrl.pathname.startsWith(p));

  if (!data?.claims && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Efter inloggning tillbaka dit man skulle (godkännande-sidan, ärende från ett mejl m.m.)
    const next = request.nextUrl.pathname === "/" ? null : request.nextUrl.pathname + request.nextUrl.search;
    url.search = next ? `?next=${encodeURIComponent(next)}` : "";
    return redirectKeepingSession(url, response);
  }

  // Kunder får bara se projekt, sin Inbox (bara sådant som rör dem) och sina egna inställningar – alla andra sidor skickas till projektlistan
  const path = request.nextUrl.pathname;
  const customerAllowed = ["/kunder", "/inbox", "/installningar", "/api", "/oauth", "/_next"].some((p) => path === p || path.startsWith(p + "/"));
  if (data?.claims && !isPublic && !customerAllowed) {
    // Kund eller anställd följer med i inloggningen (app_metadata, se migreringen user_type_claim).
    // Äldre inloggningar utan uppgiften frågar databasen tills de förnyats.
    const meta = data.claims.app_metadata as { user_type?: string } | undefined;
    const userType =
      meta && "user_type" in meta
        ? meta.user_type
        : (await supabase.from("profiles").select("user_type").eq("id", data.claims.sub).maybeSingle()).data?.user_type;
    if (userType === "kund") {
      const url = request.nextUrl.clone();
      url.pathname = "/kunder";
      url.search = "";
      return redirectKeepingSession(url, response);
    }
  }
  return response;
}

/** Omdirigering som tar med nyss förnyade inloggningskakor – annars kan en förnyad session gå förlorad på vägen. */
function redirectKeepingSession(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}
