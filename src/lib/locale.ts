import { cache } from "react";
import { cookies } from "next/headers";
import { t, type Locale } from "./i18n";

/** Valt språk (cookie). Dynamisk – använd under <Suspense>. */
export const getLocale = cache(async (): Promise<Locale> => {
  const value = (await cookies()).get("locale")?.value;
  return value === "en" ? "en" : "sv";
});

/** Översättare för serverkod (sidor och server actions): const tr = await getT(); tr("Sparat"). */
export async function getT() {
  const locale = await getLocale();
  return (text: string, vars?: Record<string, string | number>) => t(locale, text, vars);
}
