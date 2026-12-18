"use server";
import { appOriginForLinks } from "@/lib/appOrigin";

import { getT } from "@/lib/locale";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured, supabaseUrl } from "@/lib/supabase/config";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { postmarkConfigured } from "@/lib/email/postmark";
import { sendCustomerWelcomeEmail, sendEmployeeWelcomeEmail } from "@/lib/email/welcome";
import type { NotificationType } from "@/lib/actions/notifications";
import type { WorkRole } from "@/lib/types";
import { WORK_ROLES } from "@/lib/workTypes";
import { NAV_HREFS } from "@/lib/navigation";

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
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase } = await me();
  if (url && !url.startsWith(`${supabaseUrl}/storage/v1/object/public/avatars/`)) return { error: tr("Ogiltig bild.") };
  const { data, error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", userId).select("id");
  if (error || !data?.length) return { error: tr("Bilden kunde inte sparas.") };
  refresh();
  return {};
}

/** Byter ditt eget namn (Inställningar → Min profil). */
export async function setMyName(fullName: string): Promise<Result> {
  const tr = await getT();
  const name = fullName.trim().replace(/\s+/g, " ").slice(0, 120);
  if (!name) return { error: tr("Skriv ditt namn.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase, user } = await me();
  const { data: saved, error } = await supabase.from("profiles").update({ full_name: name }).eq("id", user.id).select("id");
  if (error || !saved?.length) return { error: tr("Namnet kunde inte sparas.") };
  refresh();
  return {};
}

/** Sparar din födelsedag (bara dag och månad – året sätts till 2000, så ingen ålder syns). null tar bort den. */
export async function setMyBirthday(month: number | null, day: number | null): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  let value: string | null = null;
  if (month !== null || day !== null) {
    if (!Number.isInteger(month) || !Number.isInteger(day) || month! < 1 || month! > 12 || day! < 1 || day! > 31) return { error: tr("Välj både dag och månad.") };
    const d = new Date(Date.UTC(2000, month! - 1, day!));
    if (d.getUTCMonth() !== month! - 1) return { error: tr("Det datumet finns inte.") };
    value = `2000-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const { supabase, user } = await me();
  const { error } = await supabase.from("profiles").update({ birthday: value }).eq("id", user.id);
  if (error) {
    console.error("setMyBirthday:", error.message);
    return { error: tr("Födelsedagen kunde inte sparas.") };
  }
  refresh();
  return {};
}

/** Admin: byter roll. Två roller: admin och användare (medarbetare). */
export async function setUserRole(userId: string, role: "admin" | "medarbetare"): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase, user, isAdmin } = await me();
  if (!isAdmin) return { error: tr("Bara admin kan ändra roller.") };
  if (userId === user.id && role !== "admin") return { error: tr("Du kan inte ta bort din egen admin-roll.") };
  const { data: target } = await supabase.from("profiles").select("user_type").eq("id", userId).maybeSingle();
  if (target?.user_type === "kund") return { error: tr("En kund kan inte få någon annan roll.") };
  const { data: saved, error } = await supabase.from("profiles").update({ role }).eq("id", userId).select("id");
  if (error) return { error: /minst en admin/i.test(error.message) ? tr("Det måste alltid finnas minst en admin.") : tr("Rollen kunde inte sparas.") };
  if (!saved?.length) return { error: tr("Rollen kunde inte sparas.") };
  refresh();
  return {};
}

/** Byter din egen arbetsroll (Inställningar → Min profil). Styr vilken arbetstyp som är förvald vid tidrapportering. */
export async function setMyWorkRole(workRole: WorkRole): Promise<Result> {
  const tr = await getT();
  if (!WORK_ROLES.includes(workRole)) return { error: tr("Okänd arbetsroll.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase, user } = await me();
  const { error } = await supabase.from("profiles").update({ work_role: workRole }).eq("id", user.id);
  if (error) return { error: tr("Arbetsrollen kunde inte sparas.") };
  refresh();
  return {};
}

/** Admin: bjuder in en ny användare via e-post (får en länk för att välja lösenord). Namn, e-post och företag krävs. */
export async function inviteUser(input: {
  email: string;
  fullName: string;
  company: string;
  userType?: "anstalld" | "kund";
  role?: "admin" | "medarbetare";
  projectId?: string;
  /** Krävs för anställda – styr vilken arbetstyp som är förvald vid tidrapportering */
  workRole?: WorkRole;
  /** Anställda: menyval som personen inte ska se (kan ändras senare under Användare) */
  hiddenNav?: string[];
}): Promise<Result> {
  const tr = await getT();
  const clean = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim().slice(0, 120);
  const company = input.company.trim().slice(0, 120);
  if (!fullName) return { error: tr("Skriv personens namn.") };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { error: tr("Skriv en giltig e-postadress.") };
  if (!company) return { error: tr("Skriv vilket företag personen tillhör.") };
  const isCustomer = input.userType === "kund";
  if (isCustomer && !input.projectId) return { error: tr("Välj vilket projekt kunden ska tillhöra.") };
  if (!isCustomer && !WORK_ROLES.includes(input.workRole as WorkRole)) return { error: tr("Välj personens arbetsroll.") };
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase: db, isAdmin } = await me();
  if (!isAdmin) return { error: tr("Bara admin kan bjuda in.") };
  if (isCustomer) {
    const { data: project } = await db.from("projects").select("id").eq("id", input.projectId!).maybeSingle();
    if (!project) return { error: tr("Projektet finns inte.") };
  }
  if (!serviceConfigured) return { error: tr("SUPABASE_SECRET_KEY saknas i .env.local – den behövs för inbjudningar.") };

  const origin = await appOriginForLinks();
  const admin = createServiceClient();
  // Med Postmark skickar vi eget välkomstmejl; utan faller vi tillbaka på Supabases egna inbjudningsmejl.
  const ownMail = postmarkConfigured;
  const userData = { full_name: fullName, company };
  let invitedUser: { id: string } | null = null;
  let tokenHash: string | undefined;
  if (ownMail) {
    const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email: clean, options: { data: userData } });
    if (error) return inviteFailed(error.message, tr);
    invitedUser = data.user;
    tokenHash = data.properties.hashed_token;
  } else {
    const { data, error } = await admin.auth.admin.inviteUserByEmail(clean, { data: userData, redirectTo: `${origin}/auth/valj-losenord` });
    if (error) return inviteFailed(error.message, tr);
    invitedUser = data.user;
  }
  const invited = { user: invitedUser };
  if (invited.user) {
    // En kund är aldrig admin och tillhör exakt ett projekt
    const role = isCustomer ? "medarbetare" : input.role === "admin" ? "admin" : "medarbetare";
    const { error: profileError } = await admin
      .from("profiles")
      .update({
        full_name: fullName,
        company,
        role,
        user_type: input.userType === "kund" ? "kund" : "anstalld",
        work_role: isCustomer ? null : input.workRole,
        hidden_nav: isCustomer ? [] : [...new Set(input.hiddenNav ?? [])].filter((h) => NAV_HREFS.includes(h)),
      })
      .eq("id", invited.user.id);
    if (profileError) {
      console.error("inviteUser profile:", profileError.message);
      // Utan uppdaterad profil skulle kontot bli en vanlig anställd (standardvärdet) – dra tillbaka inbjudan
      await admin.auth.admin.deleteUser(invited.user.id);
      return { error: tr("Inbjudan kunde inte sparas och drogs tillbaka. Försök igen.") };
    }
    if (isCustomer) {
      const { error: memberError } = await admin.from("project_members").insert({ project_id: input.projectId!, user_id: invited.user.id });
      if (memberError) {
        // Utan projekt får kunden inte finnas kvar – dra tillbaka inbjudan
        console.error("inviteUser member:", memberError.message);
        await admin.auth.admin.deleteUser(invited.user.id);
        return { error: tr("Kunden kunde inte kopplas till projektet, inbjudan drogs tillbaka.") };
      }
    }
  }
  if (ownMail && invited.user) {
    const sent = isCustomer
      ? await sendCustomerWelcomeEmail({
          to: clean,
          fullName,
          origin,
          passwordUrl: `${origin}/auth/valj-losenord?token_hash=${encodeURIComponent(tokenHash!)}&type=invite`,
        })
      : await sendEmployeeWelcomeEmail({ to: clean, fullName, origin });
    if (!sent) {
      if (isCustomer) {
        // Utan mejl når kunden aldrig sin länk – dra tillbaka inbjudan så den kan skickas om
        await admin.auth.admin.deleteUser(invited.user.id);
        return { error: tr("Välkomstmejlet kunde inte skickas, inbjudan drogs tillbaka. Försök igen.") };
      }
      refresh();
      return { error: tr("Användaren är inbjuden, men välkomstmejlet kunde inte skickas.") };
    }
  }
  refresh();
  return {};
}

function inviteFailed(message: string, tr: Awaited<ReturnType<typeof getT>>): Result {
  if (/already|registered|exists/i.test(message)) return { error: tr("Det finns redan en användare med den adressen.") };
  console.error("inviteUser:", message);
  return { error: tr("Inbjudan kunde inte skickas.") };
}

/** Admin: tar bort (inaktiverar) en användare – kan inte logga in, försvinner ur listor. Historiken finns kvar. */
export async function setUserActive(userId: string, active: boolean): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase, user, isAdmin } = await me();
  if (!isAdmin) return { error: tr("Bara admin kan ta bort användare.") };
  if (userId === user.id) return { error: tr("Du kan inte ta bort dig själv.") };
  const { data: saved, error } = await supabase.from("profiles").update({ active }).eq("id", userId).select("id");
  if (error) return { error: /minst en admin/i.test(error.message) ? tr("Det måste alltid finnas minst en admin.") : tr("Ändringen kunde inte sparas.") };
  if (!saved?.length) return { error: tr("Ändringen kunde inte sparas.") };
  if (serviceConfigured) {
    const { error: banError } = await createServiceClient().auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
    if (banError) {
      // Utan spärren kan personen fortfarande logga in – säg hellre att det inte gick än att visa hen som borttagen
      console.error("setUserActive ban:", banError.message);
      await supabase.from("profiles").update({ active: !active }).eq("id", userId);
      return { error: tr("Ändringen kunde inte sparas.") };
    }
  }
  if (!active) await supabase.from("project_members").delete().eq("user_id", userId);
  refresh();
  return {};
}

/** Dina notisval. Allt är på från början; avstängda typer sparas som false. */
export async function saveNotifyPrefs(prefs: Partial<Record<NotificationType, boolean>>): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase, user } = await me();
  const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, notify: prefs }, { onConflict: "user_id" });
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  revalidatePath("/installningar");
  return {};
}

/** Dina mejlval för notiser: huvudreglage och per typ. */
export async function saveEmailPrefs(enabled: boolean, types: Partial<Record<NotificationType, boolean>>): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { supabase, user } = await me();
  const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, email_enabled: enabled, email_notify: types }, { onConflict: "user_id" });
  if (error) return { error: tr("Inställningen kunde inte sparas.") };
  revalidatePath("/installningar");
  return {};
}

/** Admin: drar tillbaka en inbjudan (bara för den som aldrig har loggat in). */
export async function revokeInvite(userId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { isAdmin } = await me();
  if (!isAdmin) return { error: tr("Bara admin kan dra tillbaka inbjudningar.") };
  if (!serviceConfigured) return { error: tr("SUPABASE_SECRET_KEY saknas i .env.local.") };
  const admin = createServiceClient();
  const { data, error: getError } = await admin.auth.admin.getUserById(userId);
  if (getError || !data.user) return { error: tr("Inbjudan finns inte.") };
  if (data.user.last_sign_in_at) return { error: tr("Personen har redan loggat in – ta bort användaren i stället.") };
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    console.error("revokeInvite:", error.message);
    return { error: tr("Inbjudan kunde inte dras tillbaka.") };
  }
  // Personen har aldrig loggat in, så det finns ingen historik att spara – profilraden kan
  // tas bort helt i stället för att anonymiseras (annars dyker den upp som "användare").
  const { error: profileError } = await admin.from("profiles").delete().eq("id", userId);
  if (profileError) console.error("revokeInvite profile:", profileError.message);
  refresh();
  return {};
}

/**
 * Admin: tar bort en användare helt. Inloggningen i Supabase raderas, men allt personen
 * har gjort (tid, kommentarer, anteckningar …) finns kvar, kopplat till "Borttagen användare".
 */
export async function deleteUser(userId: string): Promise<Result> {
  const tr = await getT();
  if (!isSupabaseConfigured) return { error: tr(DEMO.error) };
  const { user, isAdmin } = await me();
  if (!isAdmin) return { error: tr("Bara admin kan ta bort användare.") };
  if (userId === user.id) return { error: tr("Du kan inte ta bort dig själv.") };
  if (!serviceConfigured) return { error: tr("SUPABASE_SECRET_KEY saknas i .env.local.") };
  const admin = createServiceClient();

  // Sista admin får inte tas bort – kolla innan något hunnit spärras
  const { data: victim } = await admin.from("profiles").select("role, active").eq("id", userId).maybeSingle();
  if (victim?.role === "admin" && victim.active) {
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin").eq("active", true).neq("id", userId);
    if (!count) return { error: tr("Det måste alltid finnas minst en admin.") };
  }

  // 1. Spärra inloggningen direkt, så inget hinner hända om något längre ned misslyckas.
  // Inloggningen kan redan saknas (t.ex. en tidigare borttagning som bara kom halvvägs) – då
  // finns inget att spärra, och profilen ska ändå städas bort nedan.
  const { data: authUser } = await admin.auth.admin.getUserById(userId);
  const hasAuthUser = Boolean(authUser?.user);
  if (hasAuthUser) {
    const { error: banError } = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
    if (banError) return { error: tr("Användaren kunde inte tas bort.") };
  }

  // 2. Anonymisera profilen (raden behålls så att historiken har något att peka på).
  const { error: anonError } = await admin
    .from("profiles")
    .update({
      full_name: "Borttagen användare",
      email: null,
      avatar_url: null,
      company: null,
      jira_account_id: null,
      severa_user_guid: null,
      role: "medarbetare",
      active: false,
      anonymized_at: new Date().toISOString(),
    })
    .eq("id", userId);
  if (anonError) {
    console.error("deleteUser anonymize:", anonError.message);
    return { error: tr("Användaren kunde inte anonymiseras.") };
  }

  // 3. Rensa rent personligt: medlemskap, kopplingar, inställningar, notiser, API-nycklar.
  for (const [table, column] of [
    ["project_members", "user_id"],
    ["google_connections", "user_id"],
    ["user_settings", "user_id"],
    ["notifications", "user_id"],
    ["api_tokens", "user_id"],
    ["task_reads", "user_id"],
  ] as const) {
    const { error } = await admin.from(table).delete().eq(column, userId);
    if (error) console.error(`deleteUser ${table}:`, error.message);
  }

  // Profilbilden är personlig data och tas bort ur lagringen.
  const { data: files } = await admin.storage.from("avatars").list(userId);
  if (files?.length) await admin.storage.from("avatars").remove(files.map((f) => `${userId}/${f.name}`));

  // 4. Ta bort inloggningen i Supabase.
  if (hasAuthUser) {
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error("deleteUser auth:", deleteError.message);
      return { error: tr("Profilen är anonymiserad och inloggningen spärrad, men kontot kunde inte raderas helt.") };
    }
  }
  refresh();
  return {};
}
