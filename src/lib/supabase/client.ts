import { createBrowserClient } from "@supabase/ssr";
import { supabaseAnonKey, supabaseUrl } from "./config";

/** Supabase-klient för komponenter som körs i webbläsaren ("use client"). */
export function createClient() {
  return createBrowserClient(supabaseUrl, supabaseAnonKey);
}
