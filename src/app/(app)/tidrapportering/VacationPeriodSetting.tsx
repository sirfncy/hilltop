"use client";

import { useState, useTransition } from "react";
import { Palmtree } from "lucide-react";
import { saveVacationMonth } from "@/lib/actions/settings";
import { monthNames } from "@/lib/absence";
import { useLocale, useT } from "@/components/LocaleProvider";
import { safeAction } from "@/lib/safeAction";

/** Admin: när en ny semesterperiod börjar (nya semesterdagar den 1:a i vald månad). */
export function VacationPeriodSetting({ month }: { month: number }) {
  const tr = useT();
  const months = monthNames(useLocale());
  const [value, setValue] = useState(month);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  const save = (next: number) => {
    const before = value;
    setValue(next);
    startTransition(async () => {
      const res = await safeAction(saveVacationMonth(next));
      if (res.error) setValue(before);
      setMsg(res.error ? { text: res.error } : { text: tr("Sparat."), ok: true });
    });
  };

  const endMonth = months[(value + 10) % 12];
  return (
    <div className="flex items-start gap-4 rounded-xl border border-line bg-surface px-5 py-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
        <Palmtree size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">{tr("Semesterperiod")}</h3>
        <p className="mt-0.5 text-sm text-muted">
          {tr("Då får alla nya semesterdagar. Semester, sjuk, VAB och ledighet på tidrapporteringen räknas från den 1:a i månaden till sista {month} året efter.", { month: endMonth })}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <span className="text-sm text-muted">{tr("Ny period börjar den 1")}</span>
          <select
            value={value}
            aria-label={tr("Månad då semesterperioden börjar")}
            disabled={pending}
            onChange={(e) => save(Number(e.target.value))}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary"
          >
            {months.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </select>
          {pending && <span className="text-xs text-muted">{tr("Sparar…")}</span>}
          {!pending && msg && <span className={`text-xs ${msg.ok ? "text-leaf-900" : "text-alert"}`}>{msg.text}</span>}
        </div>
      </div>
    </div>
  );
}
