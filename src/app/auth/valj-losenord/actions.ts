"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { passwordError } from "@/lib/password";
import { getT } from "@/lib/locale";

export async function setPassword(_: unknown, formData: FormData): Promise<{ error: string } | null> {
  const tr = await getT();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const rule = passwordError(password);
  if (rule) return { error: tr(rule) };
  if (password !== confirm) return { error: tr("Lösenorden är inte likadana.") };

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: tr("Länken har gått ut. Be en admin skicka en ny inbjudan.") };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error("setPassword:", error.message);
    return {
      error: /same|different/i.test(error.message)
        ? tr("Välj ett lösenord du inte använt förut.")
        : /weak|pwned|easy to guess|characters/i.test(error.message)
          ? tr("Lösenordet är för lätt att gissa. Välj ett annat.")
          : tr("Lösenordet kunde inte sparas. Försök igen."),
    };
  }
  redirect("/veckoplan");
}
