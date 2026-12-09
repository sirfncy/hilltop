import { cookies } from "next/headers";
import type { Profile } from "@/lib/types";

export const DEMO_PERSONA_COOKIE = "demo_persona";

/** De tre roller man kan växla mellan i demoläge (ingen Supabase konfigurerad). */
export const DEMO_PERSONAS: Profile[] = [
  { id: "demo-admin", full_name: "Admin Andersson", email: "admin@hilltop.se", role: "admin" },
  { id: "demo-user", full_name: "Maja Ek", email: "maja@hilltop.se", role: "medarbetare" },
  { id: "demo-customer", full_name: "Lina Kund", email: "lina@kundab.se", role: "medarbetare", user_type: "kund" },
];

/** Demokundens enda projekt – samma id som i src/lib/data/projects.ts. */
export const DEMO_CUSTOMER_PROJECT_ID = "webb";

/** Vald demoroll (cookie), eller admin om ingen är vald än. */
export async function getDemoPersona(): Promise<Profile> {
  const id = (await cookies()).get(DEMO_PERSONA_COOKIE)?.value;
  return DEMO_PERSONAS.find((p) => p.id === id) ?? DEMO_PERSONAS[0];
}
