"use client";

import Link from "next/link";
import { CheckSquare } from "lucide-react";
import { t, type Locale } from "@/lib/i18n";
import { useLocale } from "./LocaleProvider";
import type { Task } from "@/lib/types";

/** Etikett och färg per status – delas av ärendelistorna och ärendelänkarna. */
export const TASK_STATUS: Record<Task["status"], { label: string; tag: string; dot: string }> = {
  inbox: { label: "Inkorg", tag: "border-line bg-subtle text-ink-2", dot: "border border-line-strong bg-surface" },
  todo: { label: "Att göra", tag: "border-line bg-subtle text-ink-2", dot: "border border-line-strong bg-surface" },
  in_progress: { label: "Pågår", tag: "border-sun-700/40 bg-sun-100 text-sun-900", dot: "bg-sun-700" },
  done: { label: "Klart", tag: "border-leaf-700/30 bg-leaf-100 text-leaf-900", dot: "bg-leaf-700" },
};

/** Liten statusetikett, t.ex. "Pågår". */
export function StatusLozenge({ status, label, locale: localeProp }: { status: Task["status"]; label?: string; locale?: Locale }) {
  const ctxLocale = useLocale();
  const locale = localeProp ?? ctxLocale;
  return (
    <span className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-px text-[11px] font-medium ${TASK_STATUS[status].tag}`}>
      {t(locale, label ?? TASK_STATUS[status].label)}
    </span>
  );
}

const CHIP =
  "inline-flex max-w-full items-center gap-1.5 rounded-md border border-line bg-surface px-1.5 py-0.5 align-middle text-sm leading-5 transition-colors hover:border-line-strong hover:bg-subtle";

/**
 * Länk till ett ärende, som i Jira: ikon, nyckel och rubrik i länkfärg samt en statusetikett.
 * Ge `href` för en vanlig länk eller `onClick` när ärendet ska öppnas i panelen.
 */
export function TaskChip({
  title,
  taskKey,
  status,
  href,
  onClick,
  locale,
}: {
  title: string;
  taskKey?: string | null;
  status?: Task["status"] | null;
  href?: string | null;
  onClick?: (e: React.MouseEvent) => void;
  locale?: Locale;
}) {
  const done = status === "done";
  const body = (
    <>
      <CheckSquare size={14} aria-hidden className="shrink-0 text-leaf-900" />
      <span className={`min-w-0 truncate font-medium text-primary group-hover/chip:underline ${done ? "line-through decoration-primary/40" : ""}`}>
        {taskKey ? `${taskKey}: ` : ""}
        {title}
      </span>
      {status && <StatusLozenge status={status} locale={locale} />}
    </>
  );
  const cls = `group/chip ${CHIP} text-left`;
  return href ? (
    <Link href={href} onClick={onClick} className={cls} data-task-peek={taskKey ?? undefined}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls} data-task-peek={taskKey ?? undefined}>
      {body}
    </button>
  );
}
