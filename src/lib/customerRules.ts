import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Är den inloggade en kund? */
export async function isCustomerUser(): Promise<boolean> {
  return (await getCurrentProfile())?.user_type === "kund";
}

/** Kunder kan bara tilldela personer som är med i projektet. Personalen får tilldela vem som helst. */
export async function canAssign(projectId: string | null | undefined, assigneeId: string | null | undefined): Promise<boolean> {
  if (!assigneeId || !(await isCustomerUser())) return true;
  if (!projectId) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("project_members").select("user_id").eq("project_id", projectId).eq("user_id", assigneeId).maybeSingle();
  return Boolean(data);
}
