import Link from "next/link";
import { ArrowRight, Plus } from "lucide-react";

/**
 * Tomt läge med nästa steg: en kort text och en knapp för det man troligen vill göra.
 * `href` ger en länk (går att använda från serverkomponenter), `onClick` en knapp.
 */
export function EmptyState({
  children,
  action,
  center = false,
  plain = false,
  className = "",
}: {
  /** Utan egen ram och bakgrund, när det redan ligger i en ruta (t.ex. en tabell) */
  plain?: boolean;
  children: React.ReactNode;
  action?: { label: string; href?: string; onClick?: () => void };
  center?: boolean;
  className?: string;
}) {
  const button =
    "inline-flex h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-subtle";
  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm text-muted ${plain ? "" : "rounded-xl border border-line bg-surface"} ${center ? "flex-col justify-center py-8 text-center" : "justify-between"} ${className}`}
    >
      <span>{children}</span>
      {action &&
        (action.href ? (
          <Link href={action.href} className={button}>
            {action.label}
            <ArrowRight size={14} aria-hidden />
          </Link>
        ) : (
          <button type="button" onClick={action.onClick} className={button}>
            <Plus size={15} aria-hidden />
            {action.label}
          </button>
        ))}
    </div>
  );
}
