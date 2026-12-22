"use client";

import { useState, useTransition } from "react";
import { CalendarHeart } from "lucide-react";
import { saveHalfDayBeforeHoliday } from "@/lib/actions/settings";
import { useT } from "@/components/LocaleProvider";
import { safeAction } from "@/lib/safeAction";

/** Admin: dagen före en röd dag är en halv arbetsdag – andra halvan fylls i automatiskt. */
export function HalfDayBeforeHolidaySetting({ enabled }: { enabled: boolean }) {
  const tr = useT();
  const [value, setValue] = useState(enabled);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const toggle = () => {
    const next = !value;
    setValue(next);
    startTransition(async () => {
      const res = await safeAction(saveHalfDayBeforeHoliday(next));
      if (res.error) setValue(!next);
      setMsg(res.error ? { text: res.error } : { text: tr("Sparat."), ok: true });
    });
  };

  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <CalendarHeart size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 id="half-day-title" className="font-medium">{tr("Ledig halvdag innan röd dag")}</h3>
        <p className="mt-0.5 text-sm text-muted">{tr("Dagen före en röd dag räknas som en halv arbetsdag. Resten fylls i automatiskt, så ingen behöver registrera den tiden.")}</p>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={value}
            aria-labelledby="half-day-title"
            onClick={toggle}
            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${value ? "bg-primary" : "bg-line-strong"}`}
          >
            <span className={`absolute left-0.5 top-0.5 size-4 rounded-full bg-surface transition-transform ${value ? "translate-x-4" : ""}`} />
          </button>
          {pending && <span className="text-xs text-muted">{tr("Sparar…")}</span>}
          {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        </div>
      </div>
    </div>
  );
}
