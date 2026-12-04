"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type FormState = { error?: string } | undefined;

const DEMO_ERROR = "Demoläge – inget sparas. Koppla Supabase för att skapa på riktigt.";

async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  return { supabase, user: data.user };
}

/** Skapar ett projekt (projektets medlemmar och admin – styrs av RLS). Brädet skapas av databasen. */
export async function createProject(_: FormState, formData: FormData): Promise<FormState> {
  const name = String(formData.get("name") ?? "").trim();
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  if (!name) return { error: "Ge projektet ett namn." };
  if (!/^[A-Z][A-Z0-9]{1,9}$/.test(code)) {
    return { error: "Nyckeln ska vara 2–10 tecken, versaler och siffror, och börja med en bokstav." };
  }
  if (!isSupabaseConfigured) return { error: DEMO_ERROR };

  const { supabase, user } = await requireUser();
  // Id skapas här: du blir medlem först när raden finns, så den kan inte läsas tillbaka i samma anrop
  const data = { id: crypto.randomUUID() };
  const { error } = await supabase.from("projects").insert({ id: data.id, name, code, project_manager_id: user.id });

  if (error) {
    if (error.code === "23505") return { error: `Nyckeln ${code} används redan av ett annat projekt.` };
    if (error.code === "42501") return { error: "Du har inte behörighet att skapa projekt." };
    return { error: "Projektet kunde inte sparas." };
  }

  revalidatePath("/projekt");
  redirect(`/projekt/${data.id}`);
}

/** Skapar en task i ett projekt. Nummer (t.ex. HIL-4) och kolumn sätts av databasen. */
export async function createTask(projectId: string, _: FormState, formData: FormData): Promise<FormState> {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return { error: "Skriv en titel." };
  if (!isSupabaseConfigured) return { error: DEMO_ERROR };

  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("tasks")
    .insert({ title, project_id: projectId, assignee_id: user.id, status: "inbox" });

  if (error) return { error: "Tasken kunde inte sparas." };
  revalidatePath(`/projekt/${projectId}`);
  revalidatePath("/braden");
  return {};
}

/** Byter namn på ett projekt (projektets medlemmar och admin – styrs av RLS). Brädet byter namn automatiskt. */
export async function renameProject(projectId: string, name: string): Promise<{ error?: string }> {
  const clean = name.trim();
  if (!clean) return { error: "Projektet måste ha ett namn." };
  if (!isSupabaseConfigured) return { error: DEMO_ERROR };

  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("projects").update({ name: clean }).eq("id", projectId).select("id");
  if (error) return { error: "Namnet kunde inte sparas." };
  if (!data?.length) return { error: "Bara projektets medlemmar och admin kan byta namn på projekt." };

  revalidatePath("/projekt", "layout");
  revalidatePath("/braden");
  return {};
}

/** Admin/projektledare: om tid på projektet kan debiteras. Ej debiterbart = valet syns inte vid tidrapportering. */
export async function setProjectBillable(projectId: string, billable: boolean): Promise<{ error?: string }> {
  if (!isSupabaseConfigured) return { error: DEMO_ERROR };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("projects").update({ billable }).eq("id", projectId).select("id");
  if (error) return { error: "Inställningen kunde inte sparas." };
  if (!data?.length) return { error: "Du kan inte ändra det här projektet." };
  revalidatePath("/projekt", "layout");
  revalidatePath("/tidrapportering");
  return {};
}
