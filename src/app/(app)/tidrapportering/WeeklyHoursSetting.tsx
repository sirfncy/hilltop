"use client";

import { useState, useTransition } from "react";
import { Clock } from "lucide-react";
import { saveWeeklyHours } from "@/lib/actions/settings";
import { useT } from "@/components/LocaleProvider";
import { safeAction } from "@/lib/safeAction";

/** Admin: hur många timmar en arbetsvecka är. */
export function WeeklyHoursSetting({ hours }: { hours: number }) {
  const tr = useT();
  const [value, setValue] = useState(String(hours).replace(".", ","));
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    const n = Number(value.replace(",", "."));
    if (n === hours) return;
    startTransition(async () => {
      const res = await safeAction(saveWeeklyHours(n));
      setMsg(res.error ? { text: res.error } : { text: tr("Sparat."), ok: true });
    });
  };

  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Clock size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">{tr("Arbetstid per vecka")}</h3>
        <p className="mt-0.5 text-sm text-muted">{tr("Så mycket tid alla ska registrera per vecka. Delas jämnt på måndag–fredag. Mer tid än så hamnar på flexen.")}</p>
        <div className="mt-3 flex items-center gap-2">
          <input
            value={value}
            inputMode="decimal"
            aria-label={tr("Timmar per vecka")}
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="w-20 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
          />
          <span className="text-sm text-muted">{tr("timmar ({n} h per dag)", { n: String(Number(value.replace(",", ".")) / 5 || 0).replace(".", ",") })}</span>
          {pending && <span className="text-xs text-muted">{tr("Sparar…")}</span>}
          {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        </div>
      </div>
    </div>
  );
}
