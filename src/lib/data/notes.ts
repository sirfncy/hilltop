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
  if (!isSupabaseConfigured) return DEMO_NOTES;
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
  if (!isSupabaseConfigured) return DEMO_NOTES.filter((n) => n.project_id === projectId && n.shared);
  const supabase = await createClient();
  const { data, error } = await supabase.from("notes").select(SELECT).eq("project_id", projectId).eq("shared", true).order("created_at", { ascending: false });
  if (error) {
    console.error("getProjectNotes:", error.message);
    return [];
  }
  return (data as unknown as Row[]).map(toNote);
}

// Exempeldata (demoläge)
const demoNote = (id: string, daysAgo: number, project: [string, string] | null, shared: boolean, author: string, body: string): Note => {
  const at = new Date(Date.UTC(2026, 11, 9, 9, 0) - daysAgo * 86_400_000).toISOString();
  return {
    id: `demo-note-${id}`,
    body,
    project_id: project?.[0] ?? null,
    project_name: project?.[1] ?? null,
    shared,
    author_id: `demo-${author.toLowerCase()}`,
    author_name: DEMO_AUTHORS[author],
    mentions: [],
    created_at: at,
    updated_at: at,
  };
};

const DEMO_AUTHORS: Record<string, string> = { anna: "Anna Berg", erik: "Erik Lund", omar: "Omar Khan", maja: "Maja Ek" };
const WEB: [string, string] = ["webb", "Ny webbplats – Kund AB"];
const APP: [string, string] = ["app", "Mobilapp – Fjällstugan"];
const BANK: [string, string] = ["bank", "Intranät – Nordbanken"];

const DEMO_NOTES: Note[] = [
  demoNote("1", 0, WEB, true, "anna", "Kundgenomgång inför fredag\nVisa wireframes för startsidan först, sedan navigationen.\n- Fråga om bildmaterialet är klart\n- Bekräfta lanseringsdatum\n- Ta upp offertformuläret (WEB-2)"),
  demoNote("2", 1, null, false, "anna", "Att tänka på till sprintplaneringen\nTa bort ärenden utan estimat från sprinten. Flytta tillgänglighetsgranskningen till nästa sprint."),
  demoNote("3", 2, APP, true, "erik", "Bokningskalendern – tekniska beslut\nVi använder ett eget datumval i stället för biblioteket, eftersom tidszonerna blev fel i lågsäsong.\nPush skickas via servern, inte direkt från appen."),
  demoNote("4", 3, BANK, true, "omar", "Behörighetsmodell – genomgång med kunden\nTre nivåer: läsa, redigera, publicera. Chefer får egen vy på startsidan.\nKunden vill ha spårbarhet över vem som ändrat vad."),
  demoNote("5", 5, null, false, "anna", "Idéer till workshopen\nVision till strategi: börja med kundens egna ord, inte våra. Avsätt 20 minuter till en avslutande prioriteringsövning."),
  demoNote("6", 6, WEB, false, "maja", "Texter till webbplatsen\nFörslag på rubriker är inskickade. Väntar på svar om tonläge – kunden vill låta mer personliga."),
  demoNote("7", 9, null, true, "erik", "Julbord och julklappar\nBokat bord för 12 personer den 18 december. Kom ihåg att meddela allergier till restaurangen i god tid."),
];
