import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export type RoomRow = { id: string; name: string; resource_email: string; location: string | null; capacity: number | null };

const DEMO_ROOMS: RoomRow[] = [
  { id: "demo-1", name: "Muteboxen", resource_email: "muteboxen@resource.calendar.google.com", location: "SH, våning 2", capacity: 4 },
  { id: "demo-2", name: "Stora rummet", resource_email: "stora@resource.calendar.google.com", location: "SH, våning 1", capacity: 12 },
];

/** Organisationens mötesrum som admin har lagt in, i bokstavsordning. */
export async function getRooms(): Promise<RoomRow[]> {
  if (!isSupabaseConfigured) return DEMO_ROOMS;
  const supabase = await createClient();
  const { data, error } = await supabase.from("meeting_rooms").select("id, name, resource_email, location, capacity").order("name");
  if (error) console.error("getRooms:", error.message);
  return (data ?? []) as RoomRow[];
}
