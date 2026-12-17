"use client";

import Link from "next/link";
import { LinkSpinner } from "@/components/Spinner";
import { useRef } from "react";
import { onRadioGroupKeyDown, useRadioGroup } from "@/lib/hooks/useRadioGroup";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  /** Litet tal efter texten, t.ex. antal. */
  count?: number;
  icon?: React.ReactNode;
  /** Bara ikon visas; texten används som aria-label och tooltip. */
  iconOnly?: boolean;
  /** Om satt blir valet en länk (t.ex. period i adressen) i stället för en knapp. */
  href?: string;
};

/**
 * Den gemensamma växlaren (segmenterad kontroll).
 * md = lika hög som sökfältet (38 px), sm = lika hög som verktygsradens knappar (34 px).
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "md",
  fill = false,
  className = "",
}: {
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange?: (value: T) => void;
  size?: "md" | "sm";
  /** Fyller hela bredden med lika stora val. */
  fill?: boolean;
  className?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  useRadioGroup(group);
  return (
    <div
      ref={group}
      onKeyDown={onRadioGroupKeyDown}
      role="radiogroup"
      aria-label={label}
      className={`${fill ? "flex w-full" : "inline-flex"} ${size === "md" ? "h-[38px]" : "h-[34px]"} shrink-0 items-stretch gap-0.5 rounded-lg bg-subtle p-0.5 ${className}`}
    >
      {options.map((o) => {
        const on = o.value === value;
        const cls = `${fill ? "flex-1" : ""} inline-flex items-center justify-center gap-1.5 rounded-md ${o.iconOnly ? "aspect-square" : "px-3"} text-sm transition-colors ${
          on ? "bg-surface font-medium text-ink shadow-sm" : "text-muted hover:text-ink"
        }`;
        const inner = (
          <>
            {o.icon}
            {!o.iconOnly && o.label}
            {o.count !== undefined && <span className="text-xs text-muted">{o.count}</span>}
          </>
        );
        if (o.href) {
          return (
            <Link key={o.value} href={o.href} role="radio" aria-checked={on} aria-current={on ? "page" : undefined} className={cls}>
              <LinkSpinner size={13}>{inner}</LinkSpinner>
            </Link>
          );
        }
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.iconOnly ? o.label : undefined}
            title={o.iconOnly ? o.label : undefined}
            onClick={() => !on && onChange?.(o.value)}
            className={cls}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}
