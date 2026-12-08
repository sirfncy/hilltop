"use client";

import { useT } from "./LocaleProvider";

/** Växla sortering, t.ex. egen ordning eller epic. */
export function SortToggle<T extends string>({
  value,
  onChange,
  options = [
    ["manual", "Manuell"],
    ["epic", "Epic"],
  ] as unknown as [T, string][],
}: {
  value: T;
  onChange: (v: T) => void;
  options?: [T, string][];
}) {
  const tr = useT();
  return (
    <div role="group" aria-label={tr("Sortera")} className="flex items-center gap-1 text-xs">
      <span className="mr-1 text-muted">{tr("Sortera")}</span>
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`rounded-md px-2 py-1 transition-colors ${
            value === key ? "bg-primary-soft font-medium text-primary" : "text-ink-2 hover:bg-subtle hover:text-ink"
          }`}
        >
          {tr(label)}
        </button>
      ))}
    </div>
  );
}
