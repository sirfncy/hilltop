import { cookies } from "next/headers";
import type { Locale } from "./i18n";

/** Valt språk (cookie). Dynamisk – använd under <Suspense>. */
export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get("locale")?.value;
  return value === "en" ? "en" : "sv";
}
