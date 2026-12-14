import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Person, Profile } from "@/lib/types";

export const DEMO_PEOPLE: Person[] = [
  { id: "demo-anna", full_name: "Anna Berg", email: "anna@example.com" },
  { id: "demo-erik", full_name: "Erik Lund", email: "erik@example.com" },
  { id: "demo-sara", full_name: "Sara Holm", email: "sara@example.com" },
  { id: "demo-omar", full_name: "Omar Khan", email: "omar@example.com" },
  { id: "demo-maja", full_name: "Maja Ek", email: "maja@example.com" },
];

/** Alla aktiva användare – för att välja vem en task är tilldelad. Memoiserad per request (sidomenyn och sidan behöver ofta samma lista). */
export const getPeople = cache(async (): Promise<Person[]> => {
  if (!isSupabaseConfigured) return DEMO_PEOPLE;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, avatar_url")
    .eq("active", true)
    .order("full_name", { ascending: true });

  if (error) {
    console.error("getPeople:", error.message);
    return [];
  }
  return data;
});

/** Inloggad användares roll (null om utloggad). I demoläge: admin, så allt syns. */
export async function getMyRole(): Promise<Profile["role"] | null> {
  if (!isSupabaseConfigured) return "admin";
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  return (data?.role as Profile["role"] | undefined) ?? null;
}
