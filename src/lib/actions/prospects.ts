"use server";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient, getAuth } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentProfile } from "@/lib/auth";
import { getActivities } from "@/lib/data/prospects";
import {
  isActivityKind,
  isProspectStatus,
  type ActivityKind,
  type ProspectActivity,
  type ProspectContact,
  type ProspectPatch,
  type ProspectStatus,
} from "@/lib/prospects";
import { NAV_HREFS } from "@/lib/navigation";

type Result = { error?: string };
const UUID = /^[0-9a-f-]{36}$/;

/**
 * I demoläge sparas inget, men tavlan och panelen fungerar ändå (ändringarna finns kvar tills sidan laddas om).
 * Därför svarar åtgärderna utan fel – utom att göra om till kund, som skulle behöva en riktig kund.
 */
const demo = () => !isSupabaseConfigured;

async function staff() {
  const [supabase, auth, profile] = await Promise.all([createClient(), getAuth(), getCurrentProfile()]);
  if (!auth.user || !profile || profile.user_type === "kund") throw new Error("Ingen behörighet");
  return { supabase, user: auth.user, profile };
}

const refresh = () => revalidatePath("/prospekt");
const clean = (v: string | null | undefined, max: number) => {
  const t = (v ?? "").trim().slice(0, max);
  return t || null;
};

/** Skapar ett prospekt överst i en kolumn. Du blir ansvarig. */
export async function createProspect(name: string, status: ProspectStatus = "ny"): Promise<Result & { id?: string }> {
  const tr = await getT();
  const n = name.trim().replace(/\s+/g, " ").slice(0, 200);
  if (!n) return { error: tr("Skriv företagets namn.") };
  if (!isProspectStatus(status)) return { error: tr("Okänd status.") };
  if (demo()) return { id: crypto.randomUUID() };
  const { supabase, user } = await staff();
  // Nya hamnar överst: en lägre ordning än allt annat i kolumnen
  const { data: first } = await supabase.from("prospects").select("sort_order").eq("status", status).order("sort_order").limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("prospects")
    .insert({ name: n, status, owner_id: user.id, sort_order: (first?.sort_order ?? 1) - 1 })
    .select("id")
    .single();
  if (error) {
    console.error("createProspect:", error.message);
    return { error: tr("Prospektet kunde inte sparas.") };
  }
  refresh();
  return { id: data.id };
}

/** Ändrar ett eller flera fält. */
export async function updateProspect(id: string, patch: ProspectPatch): Promise<Result> {
  const tr = await getT();
  if (!UUID.test(id) && !demo()) return { error: tr("Ogiltigt prospekt.") };
  const row: Record<string, unknown> = {};
  if ("name" in patch) {
    const n = clean(patch.name, 200);
    if (!n) return { error: tr("Skriv företagets namn.") };
    row.name = n;
  }
  if ("status" in patch) {
    if (!isProspectStatus(patch.status)) return { error: tr("Okänd status.") };
    row.status = patch.status;
  }
  if ("owner_id" in patch) {
    if (patch.owner_id && !UUID.test(patch.owner_id) && !demo()) return { error: tr("Okänd person.") };
    row.owner_id = patch.owner_id ?? null;
  }
  if ("value" in patch) {
    const v = patch.value;
    if (v != null && (!Number.isFinite(v) || v < 0 || v > 9_999_999_999)) return { error: tr("Skriv ett belopp i kronor.") };
    row.value = v == null ? null : Math.round(v);
  }
  if ("website" in patch) row.website = clean(patch.website, 500);
  if ("description" in patch) row.description = clean(patch.description, 20000);
  if ("next_step" in patch) row.next_step = clean(patch.next_step, 500);
  if ("follow_up_on" in patch) {
    const d = patch.follow_up_on;
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: tr("Ogiltigt datum.") };
    row.follow_up_on = d || null;
  }
  if (demo()) return {};
  const { supabase } = await staff();
  const { data: saved, error } = await supabase.from("prospects").update(row).eq("id", id).select("id");
  if (error || !saved?.length) {
    if (error) console.error("updateProspect:", error.message);
    return { error: tr("Ändringen kunde inte sparas.") };
  }
  refresh();
  return {};
}

/** Flyttar ett prospekt till en kolumn och sparar kolumnens nya ordning. */
export async function moveProspect(id: string, status: ProspectStatus, orderedIds: string[]): Promise<Result> {
  const tr = await getT();
  if (!isProspectStatus(status)) return { error: tr("Okänd status.") };
  if (demo()) return {};
  const ids = orderedIds.filter((x) => UUID.test(x)).slice(0, 500);
  if (!UUID.test(id) || !ids.includes(id)) return { error: tr("Ogiltigt prospekt.") };
  const { supabase } = await staff();
  const { error } = await supabase.from("prospects").update({ status, sort_order: ids.indexOf(id) }).eq("id", id);
  if (error) {
    console.error("moveProspect:", error.message);
    return { error: tr("Flytten kunde inte sparas.") };
  }
  // Resten av kolumnen får sin nya plats (bara de som faktiskt ändras skrivs)
  const { data: current } = await supabase.from("prospects").select("id, sort_order").in("id", ids);
  const now = new Map((current ?? []).map((r) => [r.id as string, r.sort_order as number]));
  await Promise.all(
    ids.map((pid, i) => (pid !== id && now.get(pid) !== i ? supabase.from("prospects").update({ sort_order: i }).eq("id", pid) : null)),
  );
  refresh();
  return {};
}

/** Tar bort ett prospekt med kontakter och logg (den som skapade det, eller admin). */
export async function deleteProspect(id: string): Promise<Result> {
  const tr = await getT();
  if (demo()) return {};
  if (!UUID.test(id)) return { error: tr("Ogiltigt prospekt.") };
  const { supabase } = await staff();
  const { data, error } = await supabase.from("prospects").delete().eq("id", id).select("id");
  if (error || !data?.length) {
    if (error) console.error("deleteProspect:", error.message);
    return { error: tr("Bara den som lade till prospektet, eller en admin, kan ta bort det.") };
  }
  refresh();
  return {};
}

// ---------- Kontakter ----------

/** Sparar en kontaktperson (ny om id saknas). */
export async function saveContact(prospectId: string, c: Omit<ProspectContact, "id"> & { id?: string }, position = 0): Promise<Result & { id?: string }> {
  const tr = await getT();
  const row = {
    name: (c.name ?? "").trim().slice(0, 200),
    title: clean(c.title, 200),
    email: clean(c.email, 320),
    phone: clean(c.phone, 50),
  };
  if (!row.name && !row.email && !row.phone) return { error: tr("Skriv åtminstone ett namn, en e-post eller ett telefonnummer.") };
  if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return { error: tr("Skriv en giltig e-postadress.") };
  if (demo()) return { id: c.id ?? crypto.randomUUID() };
  if (!UUID.test(prospectId)) return { error: tr("Ogiltigt prospekt.") };
  const { supabase } = await staff();
  if (c.id) {
    if (!UUID.test(c.id)) return { error: tr("Ogiltig kontakt.") };
    const { data: saved, error } = await supabase.from("prospect_contacts").update(row).eq("id", c.id).eq("prospect_id", prospectId).select("id");
    if (error || !saved?.length) return { error: tr("Kontakten kunde inte sparas.") };
    refresh();
    return { id: c.id };
  }
  const { data, error } = await supabase.from("prospect_contacts").insert({ ...row, prospect_id: prospectId, position }).select("id").single();
  if (error) {
    console.error("saveContact:", error.message);
    return { error: tr("Kontakten kunde inte sparas.") };
  }
  refresh();
  return { id: data.id };
}

export async function deleteContact(prospectId: string, id: string): Promise<Result> {
  const tr = await getT();
  if (demo()) return {};
  if (!UUID.test(id)) return { error: tr("Ogiltig kontakt.") };
  const { supabase } = await staff();
  const { data: gone, error } = await supabase.from("prospect_contacts").delete().eq("id", id).eq("prospect_id", prospectId).select("id");
  if (error || !gone?.length) return { error: tr("Kontakten kunde inte tas bort.") };
  refresh();
  return {};
}

// ---------- Aktivitet ----------

/** Aktivitetsloggen – hämtas när panelen öppnas. */
export async function loadActivities(prospectId: string): Promise<{ activities: ProspectActivity[] | null }> {
  if (demo()) return { activities: await getActivities(prospectId) };
  if (!UUID.test(prospectId)) return { activities: null };
  // Behörighet och logg hämtas samtidigt; loggen lämnas bara ut om behörigheten håller
  const [, activities] = await Promise.all([staff(), getActivities(prospectId)]);
  return { activities };
}

/** Loggar något du gjort ("Skickat offert på ny webb"). */
export async function addActivity(prospectId: string, kind: ActivityKind, body: string): Promise<Result & { id?: string }> {
  const tr = await getT();
  const text = body.trim().slice(0, 20000);
  if (!isActivityKind(kind)) return { error: tr("Okänd typ.") };
  if (!text) return { error: tr("Skriv vad som hände.") };
  if (demo()) return { id: crypto.randomUUID() };
  if (!UUID.test(prospectId)) return { error: tr("Ogiltigt prospekt.") };
  const { supabase, user } = await staff();
  const { data, error } = await supabase
    .from("prospect_activities")
    .insert({ prospect_id: prospectId, kind, body: text, author_id: user.id })
    .select("id")
    .single();
  if (error) {
    console.error("addActivity:", error.message);
    return { error: tr("Det gick inte att spara.") };
  }
  refresh();
  return { id: data.id };
}

export async function deleteActivity(id: string): Promise<Result> {
  const tr = await getT();
  if (demo()) return {};
  if (!UUID.test(id)) return { error: tr("Ogiltig rad.") };
  const { supabase } = await staff();
  const { data, error } = await supabase.from("prospect_activities").delete().eq("id", id).select("id");
  if (error || !data?.length) return { error: tr("Raden kunde inte tas bort.") };
  refresh();
  return {};
}

// ---------- Bli kund ----------

/**
 * Gör om prospektet till en kund: skapar kunden (projektet) med namn och nyckel, kopplar prospektet till den
 * och markerar det som vunnet. Samma regel som "Ny kund": bara admin.
 */
export async function convertProspect(id: string, input: { name: string; code: string }): Promise<Result & { projectId?: string; projectName?: string }> {
  const tr = await getT();
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 200);
  const code = input.code.trim().toUpperCase();
  if (!name) return { error: tr("Ge kunden ett namn.") };
  if (!/^[A-Z][A-Z0-9]{1,2}$/.test(code)) return { error: tr("Nyckeln ska vara 2–3 tecken, versaler och siffror, och börja med en bokstav.") };
  if (demo()) return { error: tr("Demoläge – inget sparas.") };
  if (!UUID.test(id)) return { error: tr("Ogiltigt prospekt.") };
  const { supabase, user, profile } = await staff();
  if (profile.role !== "admin") return { error: tr("Bara admin kan skapa nya kunder.") };

  const { data: p } = await supabase.from("prospects").select("id, owner_id, project_id").eq("id", id).maybeSingle();
  if (!p) return { error: tr("Prospektet finns inte.") };
  if (p.project_id) return { error: tr("Prospektet är redan en kund.") };

  // Id skapas här: du blir medlem först när raden finns, så den kan inte läsas tillbaka i samma anrop
  const projectId = crypto.randomUUID();
  const { error } = await supabase.from("projects").insert({ id: projectId, name, code, project_manager_id: p.owner_id ?? user.id });
  if (error) {
    if (error.code === "23505") return { error: tr("Nyckeln {code} används redan av ett annat projekt.", { code }) };
    console.error("convertProspect project:", error.message);
    return { error: tr("Kunden kunde inte skapas.") };
  }
  const { error: linkError } = await supabase.from("prospects").update({ project_id: projectId, status: "vunnen" }).eq("id", id);
  if (linkError) {
    console.error("convertProspect link:", linkError.message);
    // Ta bort den nyss skapade kunden igen, så att ett nytt försök inte möts av "nyckeln används redan"
    const { data: undone } = await supabase.from("projects").delete().eq("id", projectId).select("id");
    if (undone?.length) return { error: tr("Prospektet kunde inte göras om till kund. Försök igen.") };
    return { error: tr("Kunden skapades, men prospektet kunde inte kopplas till den."), projectId, projectName: name };
  }
  refresh();
  revalidatePath("/kunder");
  return { projectId, projectName: name };
}

// ---------- Menyval per person (Användare) ----------

/** Admin: vilka menyval som är dolda för en person. */
export async function setHiddenNav(userId: string, hidden: string[]): Promise<Result> {
  const tr = await getT();
  const list = [...new Set(hidden)].filter((h) => NAV_HREFS.includes(h));
  if (demo()) return {};
  if (!UUID.test(userId)) return { error: tr("Okänd användare.") };
  const { supabase, profile } = await staff();
  if (profile.role !== "admin") return { error: tr("Bara admin kan ändra vad andra ser.") };
  const { error } = await supabase.from("profiles").update({ hidden_nav: list }).eq("id", userId);
  if (error) {
    console.error("setHiddenNav:", error.message);
    return { error: /hidden_nav/.test(error.message) ? tr("Databasändringen för menyval är inte körd än.") : tr("Ändringen kunde inte sparas.") };
  }
  revalidatePath("/", "layout");
  return {};
}
