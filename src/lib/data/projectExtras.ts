import { createClient } from "@/lib/supabase/server";
import { subprojectMoney } from "@/lib/data/money";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getGoogleAccessToken, listDriveFolder, type DriveFile } from "@/lib/google";
import type { Person, Sprint, Subproject } from "@/lib/types";

export type ProjectSprints = {
  active: Sprint | null;
  /** Kommande sprintar, i den ordning de ska köras */
  planned: Sprint[];
  /** Stängda sprintar, senast stängd först (för sprintrapporterna) */
  closed: Sprint[];
};

/** Projektets pågående och planerade sprintar. */
export async function getProjectSprints(projectId: string): Promise<ProjectSprints> {
  if (!isSupabaseConfigured) return { active: null, planned: [], closed: [] };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sprints")
    .select("id, name, starts_on, ends_on, status, started_at, closed_at")
    .eq("project_id", projectId)
    .order("starts_on")
    .order("started_at");
  if (error) console.error("getProjectSprints:", error.message);
  const strip = (s: { id: string; name: string; starts_on: string; ends_on: string | null }): Sprint => ({
    id: s.id,
    name: s.name,
    starts_on: s.starts_on,
    ends_on: s.ends_on,
  });
  const rows = data ?? [];
  const active = rows.find((s) => s.status === "active");
  const closed = rows
    .filter((s) => s.status === "closed")
    .sort((a, b) => (b.closed_at ?? "").localeCompare(a.closed_at ?? ""))
    .map(strip);
  return { active: active ? strip(active) : null, planned: rows.filter((s) => s.status === "planned").map(strip), closed };
}

export type ProjectMember = Person;

/** Projektets medlemmar och alla andra aktiva användare (som kan bjudas in). */
export async function getProjectMembers(projectId: string): Promise<{ members: ProjectMember[]; others: Person[] }> {
  if (!isSupabaseConfigured) return { members: [], others: [] };
  const supabase = await createClient();
  const [{ data: rows }, { data: people }] = await Promise.all([
    supabase.from("project_members").select("user_id").eq("project_id", projectId),
    supabase.from("profiles").select("id, full_name, email, avatar_url, user_type").eq("active", true).order("full_name"),
  ]);
  const ids = new Set((rows ?? []).map((r) => r.user_id));
  return {
    members: (people ?? []).filter((p) => ids.has(p.id)),
    // Kunder tillhör ett enda projekt och kan inte bjudas in till andra
    others: (people ?? []).filter((p) => !ids.has(p.id) && p.user_type !== "kund"),
  };
}

export type ProjectDocument = { id: string; title: string; url: string; kind: "doc" | "sheet" | "slides" | "other"; created_at: string };

export async function getProjectDocuments(projectId: string): Promise<ProjectDocument[]> {
  if (!isSupabaseConfigured) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_documents")
    .select("id, title, url, kind, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });
  if (error) console.error("getProjectDocuments:", error.message);
  return (data ?? []) as ProjectDocument[];
}

/** Kort info om ett ärende (för att öppna det från en notis-länk). */
export async function getTaskRef(id: string): Promise<(import("@/lib/types").TaskRef & { project_id: string | null }) | null> {
  if (!isSupabaseConfigured || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("tasks")
    .select("id, number, title, status, assignee_id, estimate_hours, project_id, projects(code)")
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const code = (data.projects as unknown as { code: string | null } | null)?.code;
  return {
    id: data.id,
    key: code && data.number ? `${code}-${data.number}` : null,
    title: data.title,
    status: data.status,
    assignee_id: data.assignee_id,
    estimate_hours: data.estimate_hours == null ? null : Number(data.estimate_hours),
    project_id: data.project_id,
  };
}

/** Projektets subprojekt (för fakturering och tidrapportering). */
export async function getSubprojects(projectId: string): Promise<Subproject[]> {
  if (!isSupabaseConfigured) {
    // Demoläge: Kund AB har två delprojekt, med olika timpris – Retainer faktureras inte
    return projectId === "webb"
      ? [
          { id: "demo-sub-1", project_id: "webb", name: "Ny webbplats", active: true, hourly_rate: null, budget: 250000 },
          { id: "demo-sub-2", project_id: "webb", name: "Retainer", active: true, hourly_rate: 0, budget: null },
        ]
      : [];
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("subprojects")
    .select("id, project_id, name, active")
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .order("name");
  if (error) console.error("getSubprojects:", error.message);
  const money = await subprojectMoney(supabase, (data ?? []).map((sp) => sp.id as string));
  return (data ?? []).map((sp) => ({
    ...sp,
    hourly_rate: money.get(sp.id)?.hourly_rate ?? null,
    budget: money.get(sp.id)?.budget ?? null,
  })) as Subproject[];
}

export type DriveListing = {
  files: DriveFile[];
  /** Varför filerna inte kunde läsas */
  problem: null | "not_connected" | "no_access" | "not_found" | "failed";
};

/** Filerna i projektets Drive-mapp (och undermappar), lästa med ditt eget Google-konto. */
export async function getProjectDriveFiles(folderId: string | null): Promise<DriveListing | null> {
  if (!folderId || !isSupabaseConfigured) return null;
  const token = await getGoogleAccessToken();
  if (!token) return { files: [], problem: "not_connected" };
  const res = await listDriveFolder(token, folderId);
  return { files: res.files, problem: res.error ?? null };
}
