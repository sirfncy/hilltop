import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { supabaseAnonKey, supabaseUrl } from "./config";

/** Supabase-klient för serverkomponenter, server actions och route handlers. */
export async function createClient() {
  await connection(); // data från databasen hämtas per besök, aldrig vid bygget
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
