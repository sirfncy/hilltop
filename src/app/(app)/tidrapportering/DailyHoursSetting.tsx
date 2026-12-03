"use client";

import { useState, useTransition } from "react";
import { Clock } from "lucide-react";
import { saveDailyHours } from "@/lib/actions/settings";

/** Admin: hur många timmar alla ska registrera per dag. */
export function DailyHoursSetting({ hours }: { hours: number }) {
  const [value, setValue] = useState(String(hours).replace(".", ","));
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    const n = Number(value.replace(",", "."));
    if (n === hours) return;
    startTransition(async () => {
      const res = await saveDailyHours(n);
      setMsg(res.error ? { text: res.error } : { text: "Sparat.", ok: true });
    });
  };

  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Clock size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">Arbetstid per dag</h3>
        <p className="mt-0.5 text-sm text-muted">Så mycket tid alla ska registrera per vardag. Styr påminnelsen och stapeln i Tidrapportering.</p>
        <div className="mt-3 flex items-center gap-2">
          <input
            value={value}
            inputMode="decimal"
            aria-label="Timmar per dag"
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="w-20 rounded-lg border border-line px-3 py-1.5 text-sm outline-none focus:border-primary"
          />
          <span className="text-sm text-muted">timmar</span>
          {pending && <span className="text-xs text-muted">Sparar…</span>}
          {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        </div>
      </div>
    </div>
  );
}
