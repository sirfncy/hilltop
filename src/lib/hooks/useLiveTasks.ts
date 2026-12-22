"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { savesUnderway } from "@/lib/saves";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { BoardCard } from "@/lib/types";

/** Ärendet efter ändringen, som databasen skickar det. Tomt om ärendet togs bort. */
type Change = { id?: string; updated_at?: string };

/** Är kortet på skärmen minst lika nytt som ändringen? */
const isShown = (change: Change, cards: BoardCard[]) =>
  cards.some((c) => c.id === change.id && c.updated_at && change.updated_at && Date.parse(c.updated_at) >= Date.parse(change.updated_at));

/**
 * Håller ärendelistor och bräden uppdaterade utan att man laddar om sidan: när någon ändrar,
 * skapar eller flyttar ett ärende hämtas sidan om i bakgrunden. Databasen skickar bara
 * ändringar på ärenden du får se (samma regler som annars).
 *
 * Dina egna ändringar kommer också hit, men svaret på sparningen hade redan sidan med sig: då är
 * kortet i `cards` lika nytt som ändringen, och inget hämtas en gång till.
 *
 * `paused` (t.ex. medan ett kort dras) skjuter upp omhämtningen tills det är klart.
 * Är fliken dold hämtas sidan om först när man kommer tillbaka.
 */
export function useLiveTasks(projectId: string, cards: BoardCard[], paused = false) {
  const router = useRouter();
  const latest = useRef({ cards, paused });
  const resume = useRef<() => void>(undefined);

  useEffect(() => {
    latest.current = { cards, paused };
  }, [cards, paused]);
  useEffect(() => {
    if (!paused) resume.current?.();
  }, [paused]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let changes: Change[] = [];

    const refresh = () => {
      if (!changes.length || latest.current.paused || document.visibilityState !== "visible") return;
      if (savesUnderway()) return later();
      const news = changes.some((change) => !isShown(change, latest.current.cards));
      changes = [];
      if (news) router.refresh();
    };
    // Flera ändringar i rad (t.ex. när en sprint stängs) blir en omhämtning
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 700);
    };
    resume.current = later;

    // Databasbiblioteket laddas efter att sidan visats, så att brädet inte väntar på det
    import("@/lib/supabase/client")
      .then(({ createClient }) => {
        if (stopped) return;
        const supabase = createClient();
        const channel = supabase
          .channel(`tasks:${projectId}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `project_id=eq.${projectId}` }, ({ new: task }) => {
            changes.push(task);
            later();
          })
          .subscribe();
        stop = () => supabase.removeChannel(channel);
      })
      .catch(() => {}); // utan uppkoppling: listan uppdateras nästa gång sidan laddas
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      stop?.();
    };
  }, [projectId, router]);
}
