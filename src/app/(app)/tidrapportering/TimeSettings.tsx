"use client";

import { useEffect, useRef, useState } from "react";
import { Settings, X } from "lucide-react";
import { WeeklyHoursSetting } from "./WeeklyHoursSetting";

/** Admin: kugghjul som öppnar en sidopanel med inställningar för tidrapportering. */
export function TimeSettings({ weeklyHours }: { weeklyHours: number }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    panel.current?.focus();
    const trigger = button.current;
    return () => {
      document.removeEventListener("keydown", esc);
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Inställningar för tidrapportering"
        title="Inställningar"
        className="rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Settings size={16} />
      </button>

      {open && (
        <>
          <div className="fade-in fixed inset-0 z-40 bg-ink/10" onClick={() => setOpen(false)} aria-hidden />
          <aside
            ref={panel}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="time-settings-title"
            className="slideover fixed inset-y-0 right-0 z-50 flex w-full max-w-[460px] flex-col border-l border-line bg-surface text-left shadow-2xl outline-none"
          >
            <header className="flex items-center gap-2 border-b border-line px-6 py-3">
              <h2 id="time-settings-title" className="font-medium">
                Inställningar för tidrapportering
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Stäng"
                className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink"
              >
                <X size={18} />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto px-6 py-6">
              <p className="mb-5 text-sm text-muted">Gäller alla i Hilltop. Bara admin ser och kan ändra detta.</p>
              <WeeklyHoursSetting hours={weeklyHours} />
            </div>
          </aside>
        </>
      )}
    </>
  );
}
