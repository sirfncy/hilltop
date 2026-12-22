import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { BoardCard, Epic } from "@/lib/types";
import { CARD, isOnBoard, timeTotals, toCard, type CardRow } from "./cards";
import { demoBoardView } from "./projectsDemo";

export type MyWorkCard = BoardCard & {
  project_name: string;
  /** true = ärendet ligger på ett bräde (startad sprint / löpande kund, utom backloggen) */
  on_board: boolean;
};

type Row = CardRow & { projects: { name: string; code: string | null; work_mode: string } | null };

/**
 * Alla aktiva (ej klara) ärenden som ligger på en person, i alla projekt – även pausade.
 * `userId` null = ärenden som ingen är tilldelad (bara huvudärenden, i projekt du ser).
 */
export async function getMyWork(userId: string | null): Promise<{ cards: MyWorkCard[]; epics: Epic[] }> {
  if (!isSupabaseConfigured) {
    // Demoläge: ärenden från demobrädet, några markerade som "senare"
    const view = demoBoardView(null);
    const mine = view.cards.filter((c) => c.status !== "done" && (userId === null ? !c.assignee_id : c.assignee_name === "Anna Berg"));
    const names: Record<string, string> = { internt: "Internt", webb: "Kund AB", app: "Fjällstugan", bank: "Nordbanken", brand: "Lindgrens" };
    return { cards: mine.map((c, i) => ({ ...c, project_name: names[c.project_id] ?? "—", on_board: i % 3 !== 2 })), epics: view.epics };
  }

  const supabase = await createClient();
  const base = supabase.from("tasks").select(`${CARD}, projects(name, code, work_mode)`);
  const { data, error } = await (userId ? base.eq("assignee_id", userId) : base.is("assignee_id", null).is("parent_id", null))
    .neq("status", "done")
    .eq("is_event", false)
    .not("project_id", "is", null)
    .overrideTypes<Row[], { merge: false }>();
  // Hellre felsidan än en tom lista som ser ut som att inget finns att göra
  if (error) throw new Error(`getMyWork: ${error.message}`);

  const projectIds = [...new Set(data.map((t) => t.project_id))];
  const [{ data: epicRows }, hours] = await Promise.all([
    projectIds.length ? supabase.from("epics").select("id, project_id, name, color").in("project_id", projectIds).order("name") : { data: [] },
    timeTotals(supabase, data),
  ]);
  const cards = data.map((t): MyWorkCard => ({
    ...toCard(t, t.projects?.code, hours),
    project_name: t.projects?.name ?? "—",
    on_board: t.board_column_id != null && isOnBoard(t, t.projects?.work_mode),
  }));
  return { cards, epics: (epicRows ?? []) as Epic[] };
}
