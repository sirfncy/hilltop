"use server";

import { getPeople } from "@/lib/data/people";
import { getProjects } from "@/lib/data/projects";
import type { Person } from "@/lib/types";

/** Projekt och personer till "Skapa"-dialogen. Hämtas först när dialogen öppnas. */
export async function getCreateOptions(): Promise<{ projects: { id: string; name: string; code: string | null }[]; people: Person[] }> {
  const [projects, people] = await Promise.all([getProjects().catch(() => []), getPeople().catch(() => [])]);
  return { projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code })), people };
}
