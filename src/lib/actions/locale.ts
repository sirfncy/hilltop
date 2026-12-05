"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/lib/i18n";

/** Sparar språkvalet i en cookie så att det följer med i webbläsaren. */
export async function setLocale(locale: Locale) {
  (await cookies()).set("locale", locale === "en" ? "en" : "sv", { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  revalidatePath("/", "layout");
  return {};
}
