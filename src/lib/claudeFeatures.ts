/**
 * Claude-funktionerna som admin slår av och på för hela teamet (sidan Funktioner). Nycklarna är desamma
 * som uppgifterna i src/lib/ai/claude.ts. En ny funktion läggs till här och i CLAUDE_TASKS.
 */
export const CLAUDE_FEATURES = [
  { key: "daySummary", name: "Dagssammanfattning", description: "Sammanfattar dagen i tidrapporteringen och föreslår vilka ärenden tiden hör till." },
  { key: "releaseNotes", name: "Release notes", description: "Skriver texten till en release utifrån ärendena i den." },
  { key: "invoiceSummary", name: "Fakturatext", description: "Skriver en kort text till kunden om vad månadens faktura gäller." },
  { key: "estimate", name: "Tidsuppskattning", description: "Föreslår ett estimat för nya ärenden utifrån hur lång tid liknande ärenden tog." },
  { key: "supportTriage", name: "Supporttriage", description: "Sätter prioritet, projekt och ansvarig på nya supportärenden. Svarar aldrig kunden." },
  { key: "mailTask", name: "Mejl till ärende", description: "Gör ett mejl i Inbox till ett färdigt ärende med text, kund, ansvarig och prioritet." },
  { key: "askHilltop", name: "Fråga Hilltop", description: "Svarar på frågor om ärenden, projekt, tid och frånvaro, utifrån det var och en får se." },
] as const;

export type ClaudeFeature = (typeof CLAUDE_FEATURES)[number]["key"];

/** Vilka funktioner som är avstängda, ur app_settings.claude_features. Saknas en funktion är den på. */
export function featureOn(features: unknown, key: ClaudeFeature): boolean {
  return !(features && typeof features === "object" && (features as Record<string, unknown>)[key] === false);
}
