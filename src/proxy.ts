import type { NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { updateSession } from "@/lib/supabase/session";

export async function proxy(request: NextRequest) {
  // Demoläget (utan inloggning) är bara till för lokal utveckling. Saknas nycklarna i produktion
  // ska appen stå still, inte släppa in alla.
  if (!isSupabaseConfigured && process.env.NODE_ENV === "production") {
    return new Response("Hilltop är inte konfigurerat.", { status: 503 });
  }
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
