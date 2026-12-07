import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./config";

// /api/mcp, /api/oauth, /.well-known, /api/slack och /api/intake kollar själva nyckel/signatur (ingen inloggning via cookie)
const PUBLIC_PATHS = ["/login", "/auth", "/api/mcp", "/api/oauth", "/.well-known", "/api/slack", "/api/intake"];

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
    // Claude-kopplingen: efter inloggning tillbaka till godkännande-sidan
    const next = request.nextUrl.pathname.startsWith("/oauth/authorize") ? request.nextUrl.pathname + request.nextUrl.search : null;
    url.search = next ? `?next=${encodeURIComponent(next)}` : "";
    return NextResponse.redirect(url);
  }
  return response;
}
