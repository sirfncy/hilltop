"use client";

import { safeAction } from "@/lib/safeAction";
import { useEffect, useState, useTransition } from "react";
import { Bell } from "lucide-react";
import { saveReminder } from "@/lib/actions/settings";
import { useT } from "@/components/LocaleProvider";
import { isDesktopApp } from "@/lib/desktop";

/** Din påminnelse om att registrera tid i slutet av dagen. */
export function ReminderSettings({ enabled, time, dailyHours }: { enabled: boolean; time: string; dailyHours: number }) {
  const [on, setOn] = useState(enabled);
  const [value, setValue] = useState(time);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [pending, startTransition] = useTransition();
  const tr = useT();

  useEffect(() => {
    // Läs webbläsarens notis-tillstånd efter att sidan har laddats
    // I Mac-appen visas påminnelsen alltid som en Mac-notis
    const p = isDesktopApp() ? "granted" : typeof Notification === "undefined" ? "unsupported" : Notification.permission;
    queueMicrotask(() => setPermission(p));
  }, []);

  const save = (nextOn: boolean, nextTime: string) =>
    startTransition(async () => {
      const res = await safeAction(saveReminder(nextOn, nextTime));
      setMsg(res.error ? { text: res.error } : { text: tr("Sparat."), ok: true });
    });

  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Bell size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">{tr("Påminnelse om tidrapportering")}</h3>
        <p className="mt-0.5 text-sm text-muted">
          {tr(
            "Vardagar, om du har registrerat mindre än {h} h den dagen. Saknas tid för förra arbetsdagen påminns du också morgonen efter kl. 8.",
            { h: String(dailyHours).replace(".", ",") },
          )}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => {
                setOn(e.target.checked);
                save(e.target.checked, value);
              }}
              className="accent-primary"
            />
            {tr("Påminn mig kl.")}
          </label>
          <input
            type="time"
            step={900}
            value={value}
            disabled={!on}
            aria-label={tr("Tid för påminnelsen")}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => value !== time && save(on, value)}
            className="rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary disabled:text-muted"
          />
          {pending && <span className="text-xs text-muted">{tr("Sparar…")}</span>}
          {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        </div>

        {on && permission === "default" && (
          <button
            type="button"
            onClick={async () => setPermission(await Notification.requestPermission())}
            className="mt-3 text-sm text-primary hover:underline"
          >
            {tr("Visa påminnelsen som notis på datorn också")}
          </button>
        )}
        {on && permission === "denied" && (
          <p className="mt-3 text-xs text-muted">{tr("Notiser är avstängda i webbläsaren – påminnelsen visas bara i Hilltop.")}</p>
        )}
        {on && permission === "granted" && <p className="mt-3 text-xs text-muted">{tr("Påminnelsen visas även som notis på datorn.")}</p>}
      </div>
    </div>
  );
}
