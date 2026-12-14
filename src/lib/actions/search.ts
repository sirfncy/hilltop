"use server";

import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { DEMO_PEOPLE } from "@/lib/data/people";
import { getT } from "@/lib/locale";

export type SearchCategory = "project" | "task" | "meeting" | "epic" | "release" | "document" | "note" | "todo" | "person";

export type SearchHit = {
  id: string;
  category: SearchCategory;
  title: string;
  /** Liten grå text under titeln (projekt, status, utdrag …). */
  detail: string | null;
  /** Intern adress, eller null om träffen är en extern länk. */
  href: string | null;
  /** Extern adress (Drive-dokument). */
  url?: string;
  /** Mötets starttid (UTC) – visas i användarens tidszon i klienten. */
  at?: string | null;
};

const LIMIT = 6;
const STATUS: Record<string, string> = { inbox: "Inbox", todo: "Att göra", in_progress: "Pågår", done: "Klar" };

/** Gör texten ofarlig i en ilike-sökning och i .or()-filter. */
const clean = (q: string) => q.trim().replace(/[%_\\,()"]/g, " ").replace(/\s+/g, " ").slice(0, 80);

const firstLine = (s: string) => s.split("\n").find((l) => l.trim())?.replace(/^[#>\-*\s]+/, "").trim() ?? "";

/** Utdrag ur en längre text, centrerat kring träffen. */
function snippet(body: string, q: string) {
  const flat = body.replace(/\s+/g, " ").trim();
  const i = flat.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return flat.slice(0, 90);
  const start = Math.max(0, i - 30);
  return (start > 0 ? "…" : "") + flat.slice(start, start + 100) + (start + 100 < flat.length ? "…" : "");
}

/**
 * Realtidssök över allt användaren får se. Går via inloggad Supabase-klient, så radnivå-
 * säkerheten (RLS) avgör vad som syns – samma regler som resten av appen.
 */
export async function searchEverything(raw: string): Promise<SearchHit[]> {
  const q = clean(raw);
  if (q.length < 1) return [];
  const like = `%${q}%`;

  if (!isSupabaseConfigured) {
    const lower = q.toLowerCase();
    return DEMO_PEOPLE.filter((p) => `${p.full_name} ${p.email}`.toLowerCase().includes(lower)).map((p) => ({
      id: p.id,
      category: "person" as const,
      title: p.full_name ?? p.email ?? "?",
      detail: p.email,
      href: `/mitt-arbete?person=${p.id}`,
    }));
  }

  const [me, tr] = await Promise.all([getCurrentProfile(), getT()]);
  if (!me) return [];
  const isLead = me.role === "admin" || me.role === "projektledare";
  const supabase = await createClient();

  // Ärendenyckel som HIL-12 → projektets nyckel + nummer
  const key = q.match(/^([A-Za-zÅÄÖåäö]{1,10})-(\d+)$/);

  const taskSelect = "id, title, status, project_id, is_event, start_at, number, projects(name, code)";
  const tasksQ = supabase
    .from("tasks")
    .select(taskSelect)
    .or(`title.ilike.${like},description.ilike.${like}`)
    .order("updated_at", { ascending: false })
    .limit(LIMIT * 2);

  const keyQ = key
    ? supabase
        .from("tasks")
        .select("id, title, status, project_id, is_event, start_at, number, projects!inner(name, code)")
        .ilike("projects.code", key[1])
        .eq("number", Number(key[2]))
        .limit(3)
    : null;

  const [projects, tasks, byKey, epics, releases, docs, notes, todos, people] = await Promise.all([
    supabase.from("projects").select("id, name, code, status").or(`name.ilike.${like},code.ilike.${like}`).order("name").limit(LIMIT),
    tasksQ,
    keyQ ?? Promise.resolve({ data: [] }),
    supabase.from("epics").select("id, name, project_id, projects(name)").ilike("name", like).limit(LIMIT),
    supabase.from("releases").select("id, name, project_id, status, projects(name)").ilike("name", like).limit(LIMIT),
    supabase.from("project_documents").select("id, title, url, project_id, projects(name)").ilike("title", like).limit(LIMIT),
    supabase.from("notes").select("id, body, project:projects(name)").ilike("body", like).order("created_at", { ascending: false }).limit(LIMIT),
    supabase.from("inbox_todos").select("id, title, done").ilike("title", like).order("created_at", { ascending: false }).limit(LIMIT),
    supabase.from("profiles").select("id, full_name, email").eq("active", true).or(`full_name.ilike.${like},email.ilike.${like}`).limit(LIMIT),
  ]);

  const out: SearchHit[] = [];
  const name = (p: unknown) => (p as { name: string } | null)?.name ?? null;

  for (const p of projects.data ?? []) {
    out.push({ id: p.id, category: "project", title: p.name, detail: p.code, href: `/projekt/${p.id}` });
  }

  // Nyckelträffar först, sedan titel-/beskrivningsträffar utan dubletter
  const seen = new Set<string>();
  type TaskHit = { id: string; title: string; status: string; project_id: string | null; is_event: boolean; start_at: string | null; number: number | null; projects: { name: string; code: string | null } | null };
  const taskRows = [...((byKey.data ?? []) as unknown as TaskHit[]), ...((tasks.data ?? []) as unknown as TaskHit[])].filter((r) => !seen.has(r.id) && seen.add(r.id));
  let nTasks = 0;
  let nMeetings = 0;
  for (const r of taskRows) {
    if (r.is_event) {
      if (nMeetings++ >= LIMIT) continue;
      out.push({ id: r.id, category: "meeting", title: r.title, detail: null, href: "/veckoplan", at: r.start_at });
      continue;
    }
    if (nTasks++ >= LIMIT) continue;
    const code = r.projects?.code && r.number ? `${r.projects.code}-${r.number}` : null;
    out.push({
      id: r.id,
      category: "task",
      title: r.title,
      detail: [code, r.projects?.name, STATUS[r.status] && tr(STATUS[r.status])].filter(Boolean).join(" · "),
      href: r.project_id ? `/projekt/${r.project_id}?arende=${r.id}` : "/mitt-arbete",
    });
  }

  for (const e of epics.data ?? []) {
    out.push({ id: e.id, category: "epic", title: e.name, detail: name(e.projects), href: `/projekt/${e.project_id}?flik=epics` });
  }
  for (const r of releases.data ?? []) {
    out.push({ id: r.id, category: "release", title: r.name, detail: name(r.projects), href: `/projekt/${r.project_id}?flik=releaser` });
  }
  for (const d of docs.data ?? []) {
    out.push({ id: d.id, category: "document", title: d.title, detail: name(d.projects), href: null, url: d.url });
  }
  for (const n of notes.data ?? []) {
    out.push({
      id: n.id,
      category: "note",
      title: firstLine(n.body) || "…",
      detail: [name(n.project), snippet(n.body, q)].filter(Boolean).join(" · "),
      href: `/anteckningar?anteckning=${n.id}`,
    });
  }
  for (const t of todos.data ?? []) {
    out.push({ id: t.id, category: "todo", title: t.title, detail: t.done ? "Klar" : null, href: "/mitt-arbete" });
  }
  // Kunder söker bara inom sina projekt (projekt, ärenden, epics, releaser, dokument) – RLS begränsar redan till deras projekt
  const customerHits = new Set<SearchCategory>(["project", "task", "epic", "release", "document"]);
  if (me.user_type === "kund") return out.filter((h) => customerHits.has(h.category));
  for (const p of people.data ?? []) {
    out.push({
      id: p.id,
      category: "person",
      title: p.full_name ?? p.email ?? "?",
      detail: p.full_name ? p.email : null,
      href: isLead ? `/mitt-arbete?person=${p.id}` : null,
    });
  }
  return out;
}

/**
 * Senast öppnade ärenden (innan man hunnit skriva något i sökrutan). Bygger på
 * task_reads – samma tabell som "sedd av"-ikonen – filtrerad till den inloggade.
 */
export async function getRecentHits(): Promise<SearchHit[]> {
  if (!isSupabaseConfigured) return [];
  const me = await getCurrentProfile();
  if (!me) return [];
  const supabase = await createClient();
  const tr = await getT();

  const { data, error } = await supabase
    .from("task_reads")
    .select("seen_at, tasks(id, title, status, project_id, number, projects(name, code))")
    .eq("user_id", me.id)
    .order("seen_at", { ascending: false })
    .limit(5);
  if (error) {
    console.error("getRecentHits:", error.message);
    return [];
  }

  type Row = { tasks: { id: string; title: string; status: string; project_id: string | null; number: number | null; projects: { name: string; code: string | null } | null } | null };
  return (data as unknown as Row[])
    .map((r) => r.tasks)
    .filter((t): t is NonNullable<Row["tasks"]> => Boolean(t))
    .map((t) => {
      const code = t.projects?.code && t.number ? `${t.projects.code}-${t.number}` : null;
      return {
        id: t.id,
        category: "task" as const,
        title: t.title,
        detail: [code, t.projects?.name, STATUS[t.status] && tr(STATUS[t.status])].filter(Boolean).join(" · "),
        href: t.project_id ? `/projekt/${t.project_id}?arende=${t.id}` : "/mitt-arbete",
      };
    });
}
