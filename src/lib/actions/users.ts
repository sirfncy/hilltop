"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import type { NotificationType } from "@/lib/actions/notifications";

type Result = { error?: string };
const DEMO = { error: "Demoläge – inget sparas." };

async function me() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Inte inloggad");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  return { supabase, user: data.user, isAdmin: profile?.role === "admin" };
}

function refresh() {
  revalidatePath("/", "layout");
}

/** Sparar profilbildens adress (din egen, eller vems som helst om du är admin – styrs av RLS). */
export async function setAvatarUrl(userId: string, url: string | null): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const { supabase } = await me();
  if (url && !url.includes("/storage/v1/object/public/avatars/")) return { error: "Ogiltig bild." };
  const { data, error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", userId).select("id");
  if (error || !data?.length) return { error: "Bilden kunde inte sparas." };
  refresh();
  return {};
}

/** Admin: byter roll. Två roller: admin och användare (medarbetare). */
export async function setUserRole(userId: string, role: "admin" | "medarbetare"): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const { supabase, user, isAdmin } = await me();
  if (!isAdmin) return { error: "Bara admin kan ändra roller." };
  if (userId === user.id && role !== "admin") return { error: "Du kan inte ta bort din egen admin-roll." };
  const { error } = await supabase.from("profiles").update({ role }).eq("id", userId);
  if (error) return { error: "Rollen kunde inte sparas." };
  refresh();
  return {};
}

/** Admin: bjuder in en ny användare via e-post (får en länk för att välja lösenord). */
export async function inviteUser(email: string, fullName: string): Promise<Result> {
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { error: "Skriv en giltig e-postadress." };
  if (!isSupabaseConfigured) return DEMO;
  const { isAdmin } = await me();
  if (!isAdmin) return { error: "Bara admin kan bjuda in." };
  if (!serviceConfigured) return { error: "SUPABASE_SECRET_KEY saknas i .env.local – den behövs för inbjudningar." };

  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const admin = createServiceClient();
  const { error } = await admin.auth.admin.inviteUserByEmail(clean, {
    data: fullName.trim() ? { full_name: fullName.trim() } : undefined,
    redirectTo: `${origin}/login`,
  });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return { error: "Det finns redan en användare med den adressen." };
    console.error("inviteUser:", error.message);
    return { error: "Inbjudan kunde inte skickas." };
  }
  refresh();
  return {};
}

/** Admin: tar bort (inaktiverar) en användare – kan inte logga in, försvinner ur listor. Historiken finns kvar. */
export async function setUserActive(userId: string, active: boolean): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const { supabase, user, isAdmin } = await me();
  if (!isAdmin) return { error: "Bara admin kan ta bort användare." };
  if (userId === user.id) return { error: "Du kan inte ta bort dig själv." };
  const { error } = await supabase.from("profiles").update({ active }).eq("id", userId);
  if (error) return { error: "Ändringen kunde inte sparas." };
  if (serviceConfigured) {
    const { error: banError } = await createServiceClient().auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
    if (banError) console.error("setUserActive ban:", banError.message);
  }
  if (!active) await supabase.from("project_members").delete().eq("user_id", userId);
  refresh();
  return {};
}

/** Dina notisval. Allt är på från början; avstängda typer sparas som false. */
export async function saveNotifyPrefs(prefs: Partial<Record<NotificationType, boolean>>): Promise<Result> {
  if (!isSupabaseConfigured) return DEMO;
  const { supabase, user } = await me();
  const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, notify: prefs }, { onConflict: "user_id" });
  if (error) return { error: "Inställningen kunde inte sparas." };
  revalidatePath("/installningar");
  return {};
}
