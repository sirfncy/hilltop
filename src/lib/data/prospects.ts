import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isProspectStatus, type Prospect, type ProspectActivity, type ProspectContact } from "@/lib/prospects";

const SELECT =
  "id, name, status, sort_order, owner_id, value, website, description, next_step, follow_up_on, project_id, created_at, " +
  "project:projects(name), creator:profiles!prospects_created_by_fkey(full_name, email), " +
  "contacts:prospect_contacts(id, name, title, email, phone, position), " +
  "activities:prospect_activities(created_at)";

type Row = Omit<Prospect, "project_name" | "contacts" | "created_by_name" | "last_activity_at" | "value"> & {
  value: number | string | null;
  project: { name: string } | null;
  creator: { full_name: string | null; email: string | null } | null;
  contacts: (ProspectContact & { position: number })[] | null;
  activities: { created_at: string }[] | null;
};

const toProspect = (r: Row): Prospect => ({
  id: r.id,
  name: r.name,
  status: isProspectStatus(r.status) ? r.status : "ny",
  sort_order: r.sort_order,
  owner_id: r.owner_id,
  value: r.value == null ? null : Number(r.value),
  website: r.website,
  description: r.description,
  next_step: r.next_step,
  follow_up_on: r.follow_up_on,
  project_id: r.project_id,
  project_name: r.project?.name ?? null,
  contacts: [...(r.contacts ?? [])].sort((a, b) => a.position - b.position).map(({ id, name, title, email, phone }) => ({ id, name, title, email, phone })),
  created_at: r.created_at,
  created_by_name: r.creator ? (r.creator.full_name ?? r.creator.email) : null,
  last_activity_at: r.activities?.[0]?.created_at ?? null,
});

/**
 * Alla prospekt (anställda ser alla). `null` = tabellen finns inte än (databasändringen är inte körd)
 * eller något gick fel – sidan visar då ett meddelande i stället för en tom tavla.
 */
export async function getProspects(): Promise<Prospect[] | null> {
  if (!isSupabaseConfigured) return DEMO_PROSPECTS;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("prospects")
    .select(SELECT)
    // Bara den senaste aktiviteten behövs i listan
    .order("created_at", { referencedTable: "prospect_activities", ascending: false })
    .limit(1, { referencedTable: "prospect_activities" })
    .order("sort_order")
    .order("created_at");
  if (error) {
    console.error("getProspects:", error.message);
    return null;
  }
  return (data as unknown as Row[]).map(toProspect);
}

type ActivityRow = Omit<ProspectActivity, "author_name"> & { author: { full_name: string | null; email: string | null } | null };

/** Ett prospekts aktivitetslogg, äldst först. */
export async function getActivities(prospectId: string): Promise<ProspectActivity[] | null> {
  if (!isSupabaseConfigured) return DEMO_ACTIVITIES[prospectId] ?? [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("prospect_activities")
    .select("id, kind, body, old_value, new_value, author_id, created_at, author:profiles!prospect_activities_author_id_fkey(full_name, email)")
    .eq("prospect_id", prospectId)
    .order("created_at");
  if (error) {
    console.error("getActivities:", error.message);
    return null;
  }
  return (data as unknown as ActivityRow[]).map(({ author, ...a }) => ({ ...a, author_name: author ? (author.full_name ?? author.email) : null }));
}

// ---------- Exempeldata (demoläge) ----------
const at = (day: number, hour = 9) => new Date(Date.UTC(2026, 11, day, hour - 1, 0)).toISOString();
const contact = (id: string, name: string, title: string | null, email: string | null, phone: string | null): ProspectContact => ({ id: `demo-c-${id}`, name, title, email, phone });
const prospect = (p: Partial<Prospect> & Pick<Prospect, "id" | "name" | "status">): Prospect => ({
  sort_order: 0,
  owner_id: null,
  value: null,
  website: null,
  description: null,
  next_step: null,
  follow_up_on: null,
  project_id: null,
  project_name: null,
  contacts: [],
  created_at: at(1),
  created_by_name: "Anna Berg",
  last_activity_at: null,
  ...p,
});

const DEMO_PROSPECTS: Prospect[] = [
  prospect({
    id: "demo-p-fjallbo",
    name: "Fjällbo Hotell",
    status: "offert",
    owner_id: "demo-anna",
    value: 180000,
    website: "fjallbohotell.se",
    description: "Vill byta bokningsmotor och göra om webben inför sommarsäsongen.",
    next_step: "Ringa Karin och gå igenom offerten",
    follow_up_on: "2026-12-16",
    contacts: [contact("1", "Karin Fjäll", "Marknadschef", "karin@fjallbohotell.se", "070-123 45 67"), contact("2", "Per Holm", "VD", "per@fjallbohotell.se", null)],
    created_at: at(2),
    last_activity_at: at(14, 15),
  }),
  prospect({
    id: "demo-p-norrsken",
    name: "Norrsken Energi",
    status: "mote",
    owner_id: "demo-erik",
    value: 420000,
    website: "norrskenenergi.se",
    next_step: "Workshop om kundportalen",
    follow_up_on: "2026-12-18",
    contacts: [contact("3", "Jonas Ek", "Digitalchef", "jonas.ek@norrskenenergi.se", "072-555 12 34")],
    last_activity_at: at(11, 10),
  }),
  prospect({
    id: "demo-p-bryggan",
    name: "Café Bryggan",
    status: "ny",
    owner_id: null,
    value: 35000,
    next_step: "Hitta rätt kontaktperson",
    contacts: [],
    created_at: at(15),
  }),
  prospect({
    id: "demo-p-lindqvist",
    name: "Lindqvist & Partners",
    status: "kontaktad",
    sort_order: 0,
    owner_id: "demo-sara",
    value: 95000,
    website: "lindqvistpartners.se",
    next_step: "Skicka case från liknande byråer",
    follow_up_on: "2026-12-12",
    contacts: [contact("4", "Elin Lindqvist", "Delägare", "elin@lindqvistpartners.se", "08-123 456 00")],
    last_activity_at: at(8, 13),
  }),
  prospect({
    id: "demo-p-kustlinjen",
    name: "Kustlinjen Rederi",
    status: "kontaktad",
    sort_order: 1,
    owner_id: "demo-anna",
    value: 260000,
    next_step: "Boka möte i januari",
    follow_up_on: "2027-01-08",
    contacts: [contact("5", "Mats Strand", "IT-ansvarig", "mats@kustlinjen.se", null)],
    last_activity_at: at(10, 11),
  }),
  prospect({
    id: "demo-p-gronsak",
    name: "Grönsaksboden",
    status: "ny",
    sort_order: 1,
    owner_id: "demo-omar",
    value: null,
    website: "gronsaksboden.se",
    created_at: at(13),
  }),
  prospect({
    id: "demo-p-vinga",
    name: "Vinga Arkitekter",
    status: "vunnen",
    owner_id: "demo-erik",
    value: 150000,
    project_id: "webb",
    project_name: "Ny webbplats – Kund AB",
    contacts: [contact("6", "Sofia Vinga", "Kontorschef", "sofia@vinga-ark.se", null)],
    last_activity_at: at(4, 14),
  }),
  prospect({
    id: "demo-p-alvdal",
    name: "Älvdalens Bageri",
    status: "forlorad",
    owner_id: "demo-maja",
    value: 60000,
    next_step: "Hör av oss i höst igen",
    contacts: [contact("7", "Lars Mjöl", "Ägare", null, "070-999 88 77")],
    last_activity_at: at(3, 16),
  }),
];

const act = (id: string, kind: ProspectActivity["kind"], author: string, when: string, body = "", old_value: string | null = null, new_value: string | null = null): ProspectActivity => ({
  id: `demo-a-${id}`,
  kind,
  body,
  old_value,
  new_value,
  author_id: null,
  author_name: author,
  created_at: when,
});

const DEMO_ACTIVITIES: Record<string, ProspectActivity[]> = {
  "demo-p-fjallbo": [
    act("1", "samtal", "Anna Berg", at(3, 10), "Första samtalet med Karin. De är missnöjda med nuvarande bokningsflöde – många avhopp i mobilen."),
    act("2", "status", "Anna Berg", at(3, 10), "", "ny", "kontaktad"),
    act("3", "mote", "Anna Berg", at(9, 13), "Möte på plats i Åre. Gick igenom behov: ny webb, bokningsmotor och nyhetsbrev. Budget runt 200 tkr."),
    act("4", "status", "Anna Berg", at(9, 13), "", "kontaktad", "mote"),
    act("5", "offert", "Anna Berg", at(14, 15), "Skickat offert på ny webb och integration mot bokningsmotorn, 180 000 kr. Giltig till 15 januari."),
    act("6", "status", "Anna Berg", at(14, 15), "", "mote", "offert"),
  ],
  "demo-p-norrsken": [
    act("7", "mejl", "Erik Lund", at(5, 9), "Skickade presentation av byrån och två case från energibranschen."),
    act("8", "mote", "Erik Lund", at(11, 10), "Digitalt möte med Jonas. De vill se en workshop-upplägg för kundportalen."),
  ],
  "demo-p-lindqvist": [act("9", "samtal", "Sara Holm", at(8, 13), "Elin var intresserad men vill se liknande uppdrag först.")],
  "demo-p-kustlinjen": [act("10", "mejl", "Anna Berg", at(10, 11), "Mats svarade – hör av oss efter nyår.")],
  "demo-p-vinga": [
    act("11", "offert", "Erik Lund", at(2, 10), "Offert på ny webbplats, 150 000 kr."),
    act("12", "kund", "Erik Lund", at(4, 14), "", null, "Ny webbplats – Kund AB"),
  ],
  "demo-p-alvdal": [act("13", "samtal", "Maja Ek", at(3, 16), "Valde en lokal byrå den här gången. Positiva till att höras igen."), act("14", "status", "Maja Ek", at(3, 16), "", "offert", "forlorad")],
};
