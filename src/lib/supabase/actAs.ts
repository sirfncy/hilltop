import { AsyncLocalStorage } from "node:async_hooks";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Låter kod utan inloggningskakor (Claude-kopplingen) köra appens vanliga server actions som en viss användare.
 * Inom runAs() returnerar createClient() den inloggade klienten i stället för kakbaserade – så gäller RLS,
 * triggers och alla behörighetskontroller precis som när användaren klickar i appen.
 */
const store = new AsyncLocalStorage<SupabaseClient>();

export function runAs<T>(client: SupabaseClient, fn: () => Promise<T>): Promise<T> {
  return store.run(client, fn);
}

export function actingClient(): SupabaseClient | undefined {
  return store.getStore();
}
