"use server";

import { getPeople } from "@/lib/data/people";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getProjects } from "@/lib/data/projects";
import type { Person } from "@/lib/types";

/** Projekt och personer till "Skapa"-dialogen. Hämtas först när dialogen öppnas. */
export async function getCreateOptions(): Promise<{ projects: { id: string; name: string; code: string | null }[]; people: Person[]; epics: { id: string; name: string; project_id: string }[] }> {
  const [projects, people, epics] = await Promise.all([getProjects().catch(() => []), getPeople().catch(() => []), getEpics()]);
  return { projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code })), people, epics };
}

async function getEpics(): Promise<{ id: string; name: string; project_id: string }[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("epics").select("id, name, project_id").order("name");
  return data ?? [];
}
