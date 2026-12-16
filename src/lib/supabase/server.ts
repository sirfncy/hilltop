import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { isInPrivateScope } from "@/lib/privateCache";
import { supabaseAnonKey, supabaseUrl } from "./config";
import { actingClient } from "./actAs";

/** Supabase-klient för serverkomponenter, server actions och route handlers. */
export async function createClient() {
  // Claude-kopplingen kör appens actions som användaren (se actAs.ts)
  const acting = actingClient();
  if (acting) return acting as unknown as Awaited<ReturnType<typeof cookieClient>>;
  return cookieClient();
}

async function cookieClient() {
  // Data från databasen hämtas per besök, aldrig vid bygget eller i en förhämtad sidram. Undantag: sidor med
  // privat cache (src/lib/privateCache.ts), där connection() inte är tillåten – där räcker kakorna.
  if (!isInPrivateScope()) await connection();
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Anropad från en serverkomponent – proxy.ts sköter förnyelse av sessionen.
        }
      },
    },
  });
}

export type AuthUser = { id: string; email: string | null };

/**
 * Vem är inloggad? Läser och kontrollerar inloggningens signatur direkt på servern (getClaims),
 * i stället för att fråga Supabases inloggningsserver över nätet (getUser) varje gång.
 * Sparas per sidladdning, så att alla delar av sidan delar på samma svar.
 * Använd getUser() bara där man måste veta att sessionen inte loggats ut på annat håll
 * (lösenordsbyte, admin, API-nycklar, godkännande av Claude).
 */
export const getAuth = cache(async (): Promise<{ user: AuthUser | null }> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return { user: null };
  return { user: { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null } };
});
