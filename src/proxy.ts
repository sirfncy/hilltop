import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { updateSession } from "@/lib/supabase/session";

export async function proxy(request: NextRequest) {
  // Demoläget (utan inloggning) är bara till för lokal utveckling. Saknas nycklarna i produktion
  // ska appen stå still, inte släppa in alla.
  if (!isSupabaseConfigured && process.env.NODE_ENV === "production") {
    return new Response("Hilltop är inte konfigurerat.", { status: 503 });
  }
  // Startsidan är Inkorgen (kunder skickas vidare till sina projekt av updateSession)
  if (request.nextUrl.pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = "/inbox";
    return NextResponse.redirect(url);
  }
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!monitoring|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
