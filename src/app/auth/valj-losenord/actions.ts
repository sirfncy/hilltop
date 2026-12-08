"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { passwordError } from "@/lib/password";

export async function setPassword(_: unknown, formData: FormData): Promise<{ error: string } | null> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const rule = passwordError(password);
  if (rule) return { error: rule };
  if (password !== confirm) return { error: "Lösenorden är inte likadana." };

  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { error: "Länken har gått ut. Be en admin skicka en ny inbjudan." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    console.error("setPassword:", error.message);
    return {
      error: /same|different/i.test(error.message)
        ? "Välj ett lösenord du inte använt förut."
        : /weak|pwned|easy to guess|characters/i.test(error.message)
          ? "Lösenordet är för lätt att gissa. Välj ett annat."
          : "Lösenordet kunde inte sparas. Försök igen.",
    };
  }
  redirect("/veckoplan");
}
