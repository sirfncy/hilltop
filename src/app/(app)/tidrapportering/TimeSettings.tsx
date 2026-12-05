"use client";

import { useRef, useState } from "react";
import { Settings, X } from "lucide-react";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { WeeklyHoursSetting } from "./WeeklyHoursSetting";

/** Admin: kugghjul som öppnar en sidopanel med inställningar för tidrapportering. */
export function TimeSettings({ weeklyHours }: { weeklyHours: number }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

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
        <SettingsPanel
          weeklyHours={weeklyHours}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

function SettingsPanel({ weeklyHours, onClose: onCloseProp }: { weeklyHours: number; onClose: () => void }) {
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  return (
    <Slideover onClose={onClose} closing={closing} labelledBy="time-settings-title" width={460}>
      <header className="flex items-center gap-2 border-b border-line px-6 py-3">
        <h2 id="time-settings-title" className="font-medium">
          Inställningar för tidrapportering
        </h2>
        <button type="button" onClick={onClose} aria-label="Stäng" className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <p className="mb-5 text-sm text-muted">Gäller alla i Hilltop. Bara admin ser och kan ändra detta.</p>
        <WeeklyHoursSetting hours={weeklyHours} />
      </div>
    </Slideover>
  );
}
