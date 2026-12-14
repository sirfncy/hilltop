import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseAnonKey, supabaseUrl } from "./config";

/** Supabase-klient för serverkomponenter, server actions och route handlers. */
export async function createClient() {
  // Kakorna läses vid varje besök, så databasen frågas aldrig vid bygget. (Ingen connection() här:
  // den är inte tillåten i sidor med privat cache, som förhämtas när man för musen över menyn.)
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
