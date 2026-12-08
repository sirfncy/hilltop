"use server";

import { getPeople } from "@/lib/data/people";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getProjects } from "@/lib/data/projects";
import { getCurrentProfile } from "@/lib/auth";
import type { Person } from "@/lib/types";

/** Projekt och personer till "Skapa"-dialogen. Hämtas först när dialogen öppnas. */
export async function getCreateOptions(): Promise<{ projects: { id: string; name: string; code: string | null }[]; people: Person[]; members?: Record<string, string[]>; epics: { id: string; name: string; project_id: string }[] }> {
  const [projects, people, epics, me] = await Promise.all([getProjects().catch(() => []), getPeople().catch(() => []), getEpics(), getCurrentProfile()]);
  // Kunder ser bara sina egna projekt (via RLS) och kan bara tilldela personer i projektet
  if (me?.user_type === "kund" && isSupabaseConfigured) {
    const supabase = await createClient();
    const { data: rows } = await supabase.from("project_members").select("project_id, user_id").in("project_id", projects.map((p) => p.id));
    const members: Record<string, string[]> = {};
    for (const r of rows ?? []) (members[r.project_id] ??= []).push(r.user_id);
    return { projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code })), people, members, epics };
  }
  return { projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code })), people, epics };
}

async function getEpics(): Promise<{ id: string; name: string; project_id: string }[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("epics").select("id, name, project_id").order("name");
  return data ?? [];
}
