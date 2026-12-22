"use client";

import { notifyTimeSaved } from "@/lib/timeSaved";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Pause, Play, Timer as TimerIcon, X } from "lucide-react";
import { discardTaskTimer, pauseTaskTimer, startTaskTimer, stopTaskTimer } from "@/lib/actions/tasks";
import type { ActiveTimer } from "@/lib/types";
import type { ProjectWithTasks } from "@/lib/data/time";
import { useT } from "@/components/LocaleProvider";
import { notifyTimersChanged } from "@/lib/dockEvents";
import { safeAction } from "@/lib/safeAction";
import { useConfirmClick } from "@/lib/hooks/useConfirmClick";

/** Sekunder till en tickande klocka: "12:34" eller "1:02:03" efter en timme. */
function formatElapsed(totalSeconds: number) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Dina klockor som tickar (eller väntar pausade) – syns även här, inte bara i ärendepanelen. */
export function ActiveTimers({ timers, projects }: { timers: ActiveTimer[]; projects: ProjectWithTasks[] }) {
  const [now, setNow] = useState(() => Date.now());
  const anyRunning = timers.some((t) => t.status === "running");

  useEffect(() => {
    if (!anyRunning) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyRunning]);

  if (timers.length === 0) return null;

  return (
    <div className="mb-6 space-y-2">
      {timers.map((timer) => (
        <TimerRow key={timer.task_id} timer={timer} now={now} subprojects={projects.find((p) => p.id === timer.project_id)?.subprojects ?? []} />
      ))}
    </div>
  );
}

function TimerRow({ timer, now, subprojects }: { timer: ActiveTimer; now: number; subprojects: { id: string; name: string }[] }) {
  const tr = useT();
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [subprojectId, setSubprojectId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { asking, confirm } = useConfirmClick();

  const elapsed = timer.accumulated_seconds + (timer.status === "running" && timer.started_at && now ? Math.max(0, (now - new Date(timer.started_at).getTime()) / 1000) : 0);

  const run = async (action: Promise<{ error?: string }>) => {
    setBusy(true);
    const res = await safeAction(action);
    setBusy(false);
    setError(res.error ?? null);
    notifyTimersChanged();
  };

  const stop = async () => {
    setBusy(true);
    const res = await safeAction(stopTaskTimer(timer.task_id, subprojectId || null));
    setBusy(false);
    notifyTimersChanged();
    if (res.error) return setError(res.error);
    notifyTimeSaved();
    setStopping(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm">
      <TimerIcon size={15} className="shrink-0 text-primary" aria-hidden />
      {timer.project_id ? (
        <Link href={`/kunder/${timer.project_id}?arende=${timer.task_id}`} className="min-w-0 truncate font-medium hover:underline">
          {timer.task_key ? `${timer.task_key} · ` : ""}
          {timer.task_title}
        </Link>
      ) : (
        <span className="min-w-0 truncate font-medium">{timer.task_title}</span>
      )}
      <span className="ml-auto font-mono tabular-nums text-ink-2">{formatElapsed(elapsed)}</span>

      {stopping ? (
        <>
          {subprojects.length > 1 && (
            <select
              value={subprojectId}
              onChange={(e) => setSubprojectId(e.target.value)}
              aria-label={tr("Projekt")}
              className="h-7 rounded-md border border-line bg-surface px-1.5 text-xs outline-none focus:border-primary"
            >
              <option value="">{tr("Välj projekt…")}</option>
              {subprojects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={stop}
            disabled={busy || (subprojects.length > 1 && !subprojectId)}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-xs font-medium text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-ink"
          >
            {tr("Klar")}
          </button>
          <button
            type="button"
            onClick={() => setStopping(false)}
            aria-label={tr("Avbryt")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
          >
            <X size={14} />
          </button>
        </>
      ) : (
        <>
          {timer.status === "running" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(pauseTaskTimer(timer.task_id))}
              aria-label={tr("Pausa klockan")}
              title={tr("Pausa klockan")}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
            >
              <Pause size={14} />
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(startTaskTimer(timer.task_id))}
              aria-label={tr("Återuppta klockan")}
              title={tr("Återuppta klockan")}
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-ink"
            >
              <Play size={14} />
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => (subprojects.length > 1 ? setStopping(true) : stop())}
            aria-label={tr("Logga tid och stoppa klockan")}
            title={tr("Logga tid och stoppa klockan")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-subtle hover:text-primary"
          >
            <Check size={14} />
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => confirm(timer.task_id, () => void run(discardTaskTimer(timer.task_id)))}
            aria-label={asking ? tr("Klicka igen för att ta bort") : tr("Ta bort klockan utan att logga tid")}
            title={tr("Ta bort klockan utan att logga tid")}
            className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-subtle ${asking ? "bg-subtle text-alert" : "text-muted hover:text-ink"}`}
          >
            <X size={14} />
          </button>
        </>
      )}
      {asking && <p role="status" className="mt-1 w-full text-xs text-alert">{tr("Klicka igen för att ta bort klockan. Tiden loggas inte.")}</p>}
      {error && <p role="alert" className="mt-1 w-full text-xs text-alert">{error}</p>}
    </div>
  );
}
