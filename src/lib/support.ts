import { Bug, CircleQuestionMark, KeyRound, MessageCircle, PencilLine, Siren, type LucideIcon } from "lucide-react";
import type { Priority, SupportInfo, SupportType, Task } from "@/lib/types";

/**
 * Typer av supportärenden. Kunden väljer en typ först (som i Jiras kundportal) –
 * frågan är skriven ur kundens perspektiv, etiketten används internt och i statistiken.
 */
export const SUPPORT_TYPES: { key: SupportType; label: string; ask: string; hint: string; icon: LucideIcon }[] = [
  { key: "bugg", label: "Fel", ask: "Något fungerar inte", hint: "En sida, knapp eller funktion beter sig fel.", icon: Bug },
  { key: "incident", label: "Driftstörning", ask: "Allt ligger nere", hint: "Sajten eller tjänsten går inte att nå alls.", icon: Siren },
  { key: "atkomst", label: "Åtkomst", ask: "Inloggning och behörighet", hint: "Någon kommer inte in eller saknar behörighet.", icon: KeyRound },
  { key: "andring", label: "Ändring", ask: "Jag vill ändra något", hint: "En text, bild eller liten justering.", icon: PencilLine },
  { key: "fraga", label: "Fråga", ask: "Jag har en fråga", hint: "Hur något fungerar eller hur man gör.", icon: CircleQuestionMark },
  { key: "ovrigt", label: "Övrigt", ask: "Något annat", hint: "Det som inte passar in någon annanstans.", icon: MessageCircle },
];

export const supportType = (key: SupportType | null | undefined) => SUPPORT_TYPES.find((t) => t.key === key) ?? SUPPORT_TYPES[SUPPORT_TYPES.length - 1];

/** Prioritet förklarad för kunden. */
export const PRIORITY_HINT: Record<Priority, string> = {
  high: "Något viktigt fungerar inte och påverkar många.",
  medium: "Det stör, men det går att arbeta runt.",
  low: "Ingen brådska – en fråga eller ett önskemål.",
};

export const DEFAULT_SLA_HOURS: Record<Priority, number> = { high: 8, medium: 24, low: 72 };

/** Status i kundens ord. */
export function customerStatus(status: Task["status"]): string {
  if (status === "done") return "Löst";
  if (status === "in_progress") return "Pågår";
  return "Mottaget";
}

export type SlaState =
  | { kind: "started"; met: boolean }
  | { kind: "breached"; ms: number }
  | { kind: "risk"; ms: number }
  | { kind: "ok"; ms: number }
  | { kind: "none" };

/**
 * Hur det går mot svarstiden: tiden räknas tills ärendet påbörjas (Pågår), inte tills det är löst.
 * "risk" = mindre än en fjärdedel av tiden (eller två timmar) kvar.
 */
export function slaState(info: SupportInfo, status: Task["status"], createdAt: string | undefined, now: number): SlaState {
  if (!info.sla_due_at) return { kind: "none" };
  const due = Date.parse(info.sla_due_at);
  if (status === "in_progress" || status === "done" || info.started_at) {
    const at = info.started_at ? Date.parse(info.started_at) : now;
    return { kind: "started", met: at <= due };
  }
  const left = due - now;
  if (left < 0) return { kind: "breached", ms: -left };
  const total = createdAt ? due - Date.parse(createdAt) : 0;
  if (left < 2 * 3600_000 || (total > 0 && left < total / 4)) return { kind: "risk", ms: left };
  return { kind: "ok", ms: left };
}

/** Kort tid i hela timmar: "3 h", "42 h". */
export function shortDuration(ms: number): string {
  // Vi räknar bara hela timmar – påbörjad timme räknas som en hel ("20 min kvar" blir "1 h kvar")
  const h = Math.max(1, Math.ceil(Math.max(0, ms) / 3_600_000));
  return `${h} h`;
}

/** Median av en lista (null om tom). */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Måndagen i veckan för ett datum (YYYY-MM-DD in, YYYY-MM-DD ut). */
export function mondayOf(iso: string): string {
  const d = new Date(iso + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO-veckonummer för ett datum (YYYY-MM-DD). */
export function isoWeek(iso: string): number {
  const d = new Date(iso + "T12:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

type SupportRow = {
  is_support?: boolean | null;
  support_type?: string | null;
  support_url?: string | null;
  sla_due_at?: string | null;
  first_response_at?: string | null;
  started_at?: string | null;
  resolved_at?: string | null;
  csat?: number | null;
  csat_comment?: string | null;
  created_by?: string | null;
  reporter?: unknown;
};

/** Supportfälten från en rad i tasks (null för vanliga ärenden). */
export function supportInfoFromRow(row: object): SupportInfo | null {
  const t = row as SupportRow;
  if (!t.is_support) return null;
  const reporter = t.reporter as { full_name: string | null; email: string | null; user_type?: string | null } | null | undefined;
  return {
    type: (SUPPORT_TYPES.some((x) => x.key === t.support_type) ? t.support_type : "ovrigt") as SupportType,
    sla_due_at: t.sla_due_at ?? null,
    first_response_at: t.first_response_at ?? null,
    started_at: t.started_at ?? null,
    resolved_at: t.resolved_at ?? null,
    reporter_id: t.created_by ?? null,
    reporter_name: reporter ? (reporter.full_name ?? reporter.email) : null,
    reporter_is_customer: reporter?.user_type === "kund",
    url: t.support_url ?? null,
    csat: t.csat ?? null,
    csat_comment: t.csat_comment ?? null,
  };
}
