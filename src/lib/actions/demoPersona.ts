"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { DEMO_PERSONA_COOKIE, DEMO_PERSONAS } from "@/lib/dev/demoPersona";

/** Byter demoroll (admin, anställd eller kund). Sparas i en cookie – ingen inloggning inblandad. */
export async function setDemoPersona(id: string): Promise<{ error?: string }> {
  if (!DEMO_PERSONAS.some((p) => p.id === id)) return { error: "Okänd roll." };
  const jar = await cookies();
  jar.set(DEMO_PERSONA_COOKIE, id, { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
  return {};
}
