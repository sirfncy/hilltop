"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/**
 * Håller ärendelistor och bräden uppdaterade utan att man laddar om sidan: när någon ändrar,
 * skapar eller flyttar ett ärende hämtas sidan om i bakgrunden. Databasen skickar bara
 * ändringar på ärenden du får se (samma regler som annars).
 *
 * `paused` (t.ex. medan ett kort dras) skjuter upp omhämtningen tills det är klart.
 * Är fliken dold hämtas sidan om först när man kommer tillbaka.
 */
export function useLiveTasks(projectId: string | null, paused = false) {
  const router = useRouter();
  const pausedRef = useRef(paused);
  const pending = useRef(false);

  // Uppskjuten omhämtning körs när pausen släpper
  useEffect(() => {
    pausedRef.current = paused;
    if (!paused && pending.current && document.visibilityState === "visible") {
      pending.current = false;
      router.refresh();
    }
  }, [paused, router]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (pausedRef.current || document.visibilityState !== "visible") {
        pending.current = true;
        return;
      }
      pending.current = false;
      router.refresh();
    };
    // Flera ändringar i rad (t.ex. när en sprint stängs) blir en omhämtning
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 700);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && pending.current) refresh();
    };

    // Databasbiblioteket laddas efter att sidan visats, så att brädet inte väntar på det
    import("@/lib/supabase/client")
      .then(({ createClient }) => {
        if (stopped) return;
        const supabase = createClient();
        const channel = supabase
          .channel(`tasks:${projectId ?? "alla"}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "tasks", ...(projectId && { filter: `project_id=eq.${projectId}` }) }, onChange)
          .subscribe();
        stop = () => supabase.removeChannel(channel);
      })
      .catch(() => {}); // utan uppkoppling: listan uppdateras nästa gång sidan laddas
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stop?.();
    };
  }, [projectId, router]);
}
