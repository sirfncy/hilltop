import { safeFetch } from "@/lib/safeFetch";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getGoogleAccessToken } from "@/lib/google";

/**
 * Mötesrum hämtas från organisationens rumskatalog i Google (Admin SDK Directory).
 * Kräver att personen vars Google-koppling används är Workspace-admin och har godkänt rumsbehörigheten.
 */

const BASE = "https://admin.googleapis.com/admin/directory/v1/customer/my_customer/resources";
/** Rummen hämtas om automatiskt när listan är äldre än så här. */
export const ROOM_SYNC_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Resource = {
  resourceName?: string;
  resourceEmail?: string;
  resourceCategory?: string;
  capacity?: number;
  buildingId?: string;
  floorName?: string;
};
type Building = { buildingId: string; buildingName?: string };

export type RoomSyncResult = { count: number; error?: undefined } | { count?: undefined; error: "no_google" | "no_access" | "failed" };

async function getAll<T>(token: string, path: string, key: string): Promise<T[] | "no_access" | "failed"> {
  const out: T[] = [];
  let pageToken = "";
  for (let i = 0; i < 20; i++) {
    const res = await safeFetch(`${BASE}/${path}?maxResults=500${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) return "no_access";
    if (!res.ok) {
      console.error(`Google ${path}:`, res.status);
      return "failed";
    }
    const data = (await res.json()) as Record<string, unknown> & { nextPageToken?: string };
    out.push(...((data[key] as T[] | undefined) ?? []));
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return out;
}

/**
 * Hämtar alla mötesrum i organisationen och ersätter listan i Hilltop.
 * `db` kan vara den inloggade adminens klient eller service-klienten (för automatisk uppdatering).
 */
export async function syncRooms(db: SupabaseClient, userId: string): Promise<RoomSyncResult> {
  const token = await getGoogleAccessToken(db as unknown as Parameters<typeof getGoogleAccessToken>[0], userId);
  if (!token) return { error: "no_google" };

  const [resources, buildings] = await Promise.all([
    getAll<Resource>(token, "calendars", "items"),
    getAll<Building>(token, "buildings", "buildings"),
  ]);
  if (resources === "no_access") return { error: "no_access" };
  if (resources === "failed") return { error: "failed" };
  const buildingName = new Map((Array.isArray(buildings) ? buildings : []).map((b) => [b.buildingId, b.buildingName ?? b.buildingId]));

  const rooms = resources
    .filter((r) => r.resourceEmail && r.resourceName && (!r.resourceCategory || r.resourceCategory === "CONFERENCE_ROOM"))
    .map((r) => ({
      name: r.resourceName!,
      resource_email: r.resourceEmail!.toLowerCase(),
      location:
        [r.buildingId ? buildingName.get(r.buildingId) : null, r.floorName ? `våning ${r.floorName}` : null].filter(Boolean).join(", ") || null,
      capacity: r.capacity && r.capacity > 0 ? r.capacity : null,
    }));

  if (rooms.length) {
    const { error } = await db.from("meeting_rooms").upsert(rooms, { onConflict: "resource_email" });
    if (error) {
      console.error("syncRooms upsert:", error.message);
      return { error: "failed" };
    }
  }
  // Rum som tagits bort i Google tas bort här också
  const keep = rooms.map((r) => r.resource_email);
  const del = db.from("meeting_rooms").delete();
  await (keep.length ? del.not("resource_email", "in", `(${keep.map((e) => `"${e}"`).join(",")})`) : del.neq("id", "00000000-0000-0000-0000-000000000000"));

  await db.from("room_sync").upsert({ id: 1, synced_by: userId, synced_at: new Date().toISOString(), room_count: rooms.length });
  return { count: rooms.length };
}
