import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";

export type NoticeTone = "info" | "success" | "warning" | "error";

const TONES: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon; role: "status" | "alert" }> = {
  info: { box: "border-primary-200 bg-primary-soft text-ink", icon: "text-primary", Icon: Info, role: "status" },
  success: { box: "border-leaf-300 bg-leaf-100 text-ink", icon: "text-leaf-900", Icon: CircleCheck, role: "status" },
  warning: { box: "border-sun-700/40 bg-sun-100 text-ink", icon: "text-sun-900", Icon: TriangleAlert, role: "status" },
  error: { box: "border-epic-red-dot/40 bg-epic-red-bg text-ink", icon: "text-epic-red-fg", Icon: CircleAlert, role: "alert" },
};

/**
 * Standardruta för meddelanden: info (blå), klart (grön), varning (gul) och fel (röd) – alltid med ikon.
 * Använd för meddelanden som ska synas tydligt; korta "Sparat"-texter bredvid en knapp kan vara vanlig text.
 */
export function Notice({
  tone = "info",
  title,
  children,
  className = "",
}: {
  tone?: NoticeTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <div role={t.role} className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm ${t.box} ${className}`}>
      <t.Icon size={16} strokeWidth={2} className={`mt-[0.15rem] shrink-0 ${t.icon}`} aria-hidden />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={title ? "text-ink-2" : ""}>{children}</div>}
      </div>
    </div>
  );
}
