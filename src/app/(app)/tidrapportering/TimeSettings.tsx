"use client";

import { useRef, useState } from "react";
import { Settings, X } from "lucide-react";
import { Slideover, useSlideoverClose } from "@/components/Slideover";
import { WeeklyHoursSetting } from "./WeeklyHoursSetting";
import { VacationPeriodSetting } from "./VacationPeriodSetting";
import { useT } from "@/components/LocaleProvider";

/** Admin: kugghjul som öppnar en sidopanel med inställningar för tidrapportering. */
export function TimeSettings({ weeklyHours, vacationMonth }: { weeklyHours: number; vacationMonth: number }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={tr("Inställningar för tidrapportering")}
        title={tr("Inställningar")}
        className="rounded-md border border-line bg-surface p-1.5 text-ink-2 hover:bg-subtle hover:text-ink"
      >
        <Settings size={16} />
      </button>

      {open && (
        <SettingsPanel
          weeklyHours={weeklyHours}
          vacationMonth={vacationMonth}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

function SettingsPanel({ weeklyHours, vacationMonth, onClose: onCloseProp }: { weeklyHours: number; vacationMonth: number; onClose: () => void }) {
  const tr = useT();
  const { close: onClose, closing } = useSlideoverClose(onCloseProp);
  return (
    <Slideover onClose={onClose} closing={closing} labelledBy="time-settings-title" width={460}>
      <header className="flex items-center gap-2 border-b border-line px-6 py-3">
        <h2 id="time-settings-title" className="font-medium">
          {tr("Inställningar för tidrapportering")}
        </h2>
        <button type="button" onClick={onClose} aria-label={tr("Stäng")} className="ml-auto rounded-md p-1 text-muted hover:bg-subtle hover:text-ink">
          <X size={18} />
        </button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-6 py-6">
        <WeeklyHoursSetting hours={weeklyHours} />
        <VacationPeriodSetting month={vacationMonth} />
      </div>
    </Slideover>
  );
}
