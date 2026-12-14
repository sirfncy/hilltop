"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { getPeople } from "@/lib/data/people";
import { getProjects } from "@/lib/data/projects";
import { getNotes, type Note } from "@/lib/data/notes";
import type { Person } from "@/lib/types";

type Result = { error?: string };
const DEMO = { error: "Demoläge – inget sparas." };
const UUID = /^[0-9a-f-]{36}$/;

function refresh(projectId?: string | null) {
  if (projectId) revalidatePath(`/projekt/${projectId}`, "page");
}

export type NotesPanelData = {
  notes: Note[];
  people: Person[];
  projects: { id: string; name: string }[];
  meId: string;
  meName: string | null;
  demo: boolean;
};

/** Allt anteckningspanelen till höger behöver. Hämtas först när panelen öppnas. */
export async function loadNotesPanel(): Promise<NotesPanelData> {
  const [me, people, projects, notes] = await Promise.all([getCurrentProfile(), getPeople(), getProjects(), getNotes()]);
  return {
    notes,
    people,
    projects: projects.map((p) => ({ id: p.id, name: p.name })),
    meId: me?.id ?? "",
    meName: me?.full_name ?? me?.email ?? null,
    demo: !isSupabaseConfigured,
  };
}

async function notify(noteId: string, userIds: string[]) {
  const ids = [...new Set(userIds)].filter((u) => UUID.test(u)).slice(0, 20); // databasen tar högst 20
  if (!ids.length) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("notify_note_mentions", { p_note: noteId, p_users: ids });
  if (error) console.error("notify_note_mentions:", error.message);
}

/** Sparar en ny anteckning. `mentions` = personer som taggats med @ och får en notis. */
export async function createNote(input: { body: string; projectId: string | null; shared: boolean; mentions: string[] }): Promise<Result & { id?: string }> {
  const tr = await getT();
  if (!input.body.trim()) return { error: tr("Skriv något först.") };
  if (input.projectId && !UUID.test(input.projectId)) return { error: tr("Ogiltigt projekt.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const mentions = [...new Set(input.mentions)].filter((u) => UUID.test(u));
  const { data, error } = await supabase
    .from("notes")
    .insert({ body: input.body.trim(), project_id: input.projectId, shared: input.shared, mentions })
    .select("id")
    .single();
  if (error || !data) return { error: tr("Anteckningen kunde inte sparas. Är databasändringen körd?") };
  await notify(data.id, mentions);
  refresh(input.projectId);
  return { id: data.id };
}

/** Ändrar texten (och vilka som är taggade). Nytt taggade får en notis. */
export async function updateNote(id: string, body: string, mentions: string[], newlyMentioned: string[]): Promise<Result> {
  const tr = await getT();
  if (!UUID.test(id)) return { error: tr("Ogiltig anteckning.") };
  if (!body.trim()) return { error: tr("Anteckningen kan inte vara tom.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notes")
    .update({ body: body.trim(), mentions: [...new Set(mentions)].filter((u) => UUID.test(u)) })
    .eq("id", id)
    .select("project_id")
    .single();
  if (error || !data) return { error: tr("Anteckningen kunde inte sparas.") };
  await notify(id, newlyMentioned);
  refresh(data.project_id);
  return {};
}

/** Byter mellan privat och delad. */
export async function setNoteShared(id: string, shared: boolean): Promise<Result> {
  const tr = await getT();
  if (!UUID.test(id)) return { error: tr("Ogiltig anteckning.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("notes").update({ shared }).eq("id", id).select("project_id").single();
  if (error || !data) return { error: tr("Det gick inte att ändra vem som ser anteckningen.") };
  refresh(data.project_id);
  return {};
}

export async function deleteNote(id: string): Promise<Result> {
  const tr = await getT();
  if (!UUID.test(id)) return { error: tr("Ogiltig anteckning.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const supabase = await createClient();
  const { data, error } = await supabase.from("notes").delete().eq("id", id).select("project_id");
  if (error || !data?.length) return { error: tr("Anteckningen kunde inte tas bort.") };
  refresh(data[0].project_id);
  return {};
}
