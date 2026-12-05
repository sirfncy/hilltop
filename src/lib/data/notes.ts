import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type Note = {
  id: string;
  body: string;
  project_id: string | null;
  project_name: string | null;
  /** true = delad med andra */
  shared: boolean;
  author_id: string;
  author_name: string | null;
  mentions: string[];
  created_at: string;
  updated_at: string;
};

const SELECT = "id, body, project_id, shared, author_id, mentions, created_at, updated_at, project:projects(name), author:profiles!notes_author_id_fkey(full_name, email)";

type Row = {
  id: string;
  body: string;
  project_id: string | null;
  shared: boolean;
  author_id: string;
  mentions: string[] | null;
  created_at: string;
  updated_at: string;
  project: { name: string } | null;
  author: { full_name: string | null; email: string | null } | null;
};

const toNote = (r: Row): Note => ({
  id: r.id,
  body: r.body,
  project_id: r.project_id,
  project_name: r.project?.name ?? null,
  shared: r.shared,
  author_id: r.author_id,
  author_name: r.author ? (r.author.full_name ?? r.author.email) : null,
  mentions: r.mentions ?? [],
  created_at: r.created_at,
  updated_at: r.updated_at,
});

/** Alla anteckningar du får se (egna, delade och där du är taggad), senaste först. Tom lista om databasändringen inte är körd. */
export async function getNotes(): Promise<Note[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("notes").select(SELECT).order("created_at", { ascending: false });
  if (error) {
    console.error("getNotes:", error.message);
    return [];
  }
  return (data as unknown as Row[]).map(toNote);
}

/** Delade anteckningar i ett projekt – visas under Dokument. */
export async function getProjectNotes(projectId: string): Promise<Note[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("notes").select(SELECT).eq("project_id", projectId).eq("shared", true).order("created_at", { ascending: false });
  if (error) {
    console.error("getProjectNotes:", error.message);
    return [];
  }
  return (data as unknown as Row[]).map(toNote);
}
