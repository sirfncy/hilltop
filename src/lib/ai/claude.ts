import { fetchWithTimeout } from "@/lib/safeFetch";

/**
 * Gemensamt för alla anrop till Claude (Anthropics API): vilken modell och ansträngning varje uppgift får,
 * om Claude är påslaget, och själva anropet med mellanlagring (prompt caching).
 */
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const anthropicConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

/** Längsta väntan på ett svar från Claude. */
const CLAUDE_TIMEOUT_MS = 90_000;

/**
 * Modell och ansträngning per uppgift – alltid den billigaste som klarar uppgiften.
 * Pris per miljon token in/ut: Haiku 5.5 $0,10/$0,50 · Sonnet 5.5 $2/$10 · Opus 5.5 $4/$20.
 * Haiku där den höll måttet i testerna; Sonnet (halva Opus-priset) där Haiku brast i omdöme.
 * Opus används inte – ingen uppgift här kräver det. Nya uppgifter: börja med Haiku, testa, gå upp vid behov.
 */
export const CLAUDE_TASKS = {
  /** Sammanfattning av dagen + förslag på ärenden – att koppla möten till rätt ärenden kräver omdöme. */
  daySummary: { model: "claude-sonnet-5-5", effort: "low" },
  /** Release notes ur ärendena. Haiku höll formatet (ren punktlista) och fick med det viktiga i testerna. */
  releaseNotes: { model: "claude-haiku-5-5", effort: "low" },
  /**
   * Fakturatext till kunden. Haiku glömde ibland en stor post och skrev branschord ("frontend") till kunden,
   * så här behövs mer omdöme.
   */
  invoiceSummary: { model: "claude-sonnet-5-5", effort: "low" },
  /** Timuppskattning av nya ärenden. Haiku låg nära Opus i testerna (±1 h) och lät sig inte styras av titeln. */
  estimate: { model: "claude-haiku-5-5", effort: "low" },
  /**
   * Sortering av nya supportärenden: prioritet, projekt och ansvarig. Haiku lät nästan alltid veckans
   * supportperson ta ärendet även när det krävde en annan roll, så den räcker inte här.
   */
  supportTriage: { model: "claude-sonnet-5-5", effort: "low" },
  /**
   * Mejl → färdigt ärende. Haiku gav textändringar till designern och lämnade "senast fredag" odaterat,
   * så den räcker inte här.
   */
  mailTask: { model: "claude-sonnet-5-5", effort: "low" },
  /** Fråga Hilltop: Haiku valde samma verktyg och filter som Opus, gav lika bra svar och svarar snabbare. */
  askHilltop: { model: "claude-haiku-5-5", effort: "low" },
} as const satisfies Record<string, { model: string; effort: "low" | "medium" | "high" }>;

export type ClaudeTask = keyof typeof CLAUDE_TASKS;

/**
 * Är Claude-funktionen på? Alla funktioner är alltid på när nyckeln (ANTHROPIC_API_KEY) finns.
 * Demoläge: alltid på, med påhittade texter. (Connectorn – Hilltop i någons egen Claude – spelar ingen roll här.)
 */
export async function claudeEnabled(): Promise<boolean> {
  if (!isSupabaseConfigured) return true;
  return anthropicConfigured();
}

type Block = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };

export type ClaudeResult = { text?: string; error?: "refusal" | "failed" | "empty" };

/**
 * Ett anrop till Claude. Ordningen är vald för mellanlagringen: system → `stable` (underlag som sällan
 * ändras, t.ex. listan över projekt och ärenden) → `input` (det som är nytt för varje anrop).
 * Allt fram till och med `stable` markeras för cache, så ett nytt anrop med samma början läser det
 * billigt (ca 1/10 av priset) i stället för att skicka det på nytt. Är början kortare än vad modellen
 * mellanlagrar (ca 500 token) händer inget – anropet fungerar ändå.
 */
export async function askClaude(
  task: ClaudeTask,
  opts: { system: string; stable?: string; input: string; maxTokens: number; schema?: Record<string, unknown> },
): Promise<ClaudeResult> {
  const { model, effort } = CLAUDE_TASKS[task];
  const content: Block[] = [];
  if (opts.stable) content.push({ type: "text", text: opts.stable, cache_control: { type: "ephemeral" } });
  content.push({ type: "text", text: opts.input });
  // Sonnet kan få en reservmodell om den avböjer; Haiku har ingen sådan på serversidan.
  const fallback = !model.startsWith("claude-haiku");

  try {
    const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2026-10-21",
        ...(fallback ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}),
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens,
        // Systemtexten är oföränderlig och ligger först – den ingår i det som mellanlagras via markeringen på `stable`
        system: opts.system,
        messages: [{ role: "user", content }],
        output_config: { effort, ...(opts.schema ? { format: { type: "json_schema", schema: opts.schema } } : {}) },
        ...(fallback ? { fallbacks: "default" } : {}),
      }),
      cache: "no-store",
    }, CLAUDE_TIMEOUT_MS);
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: { type?: string } } | null;
      console.error(`Claude (${task}) svarade ${res.status} (${err?.error?.type ?? "okänt fel"})`);
      return { error: "failed" };
    }
    const out = (await res.json()) as {
      stop_reason?: string;
      content?: { type: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
    };
    if (process.env.NODE_ENV !== "production" && out.usage) {
      const u = out.usage;
      console.info(`Claude (${task}, ${model}): in ${u.input_tokens} · cache läst ${u.cache_read_input_tokens ?? 0} · cache skriven ${u.cache_creation_input_tokens ?? 0} · ut ${u.output_tokens}`);
    }
    if (out.stop_reason === "refusal") return { error: "refusal" };
    const text = (out.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
    return text ? { text } : { error: "empty" };
  } catch (e) {
    console.error(`Claude (${task}):`, e instanceof Error ? e.message : e);
    return { error: "failed" };
  }
}

export type ClaudeMessage = { role: "user" | "assistant"; content: unknown };
export type ClaudeResponse = {
  stop_reason?: string;
  content: { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[];
};

/**
 * Ett anrop med verktyg (tool use), för uppgifter där Claude själv hämtar underlag i flera steg.
 * Hela samtalet mellanlagras automatiskt, så varje nytt steg läser det föregående billigt.
 * Svaret skickas tillbaka oförändrat i nästa steg (även Claudes tankeblock). null = fel.
 */
export async function claudeWithTools(
  task: ClaudeTask,
  opts: { system: string; tools: { name: string; description: string; input_schema: Record<string, unknown> }[]; messages: ClaudeMessage[]; maxTokens: number },
): Promise<ClaudeResponse | null> {
  const { model, effort } = CLAUDE_TASKS[task];
  const fallback = !model.startsWith("claude-haiku");
  try {
    const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2026-10-21",
        ...(fallback ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}),
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens,
        cache_control: { type: "ephemeral" },
        system: opts.system,
        tools: opts.tools,
        messages: opts.messages,
        output_config: { effort },
        ...(fallback ? { fallbacks: "default" } : {}),
      }),
      cache: "no-store",
    }, CLAUDE_TIMEOUT_MS);
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as { error?: { type?: string; message?: string } } | null;
      console.error(`Claude (${task}) svarade ${res.status} (${err?.error?.type ?? "okänt fel"}${process.env.NODE_ENV !== "production" ? `: ${err?.error?.message}` : ""})`);
      return null;
    }
    const out = (await res.json()) as ClaudeResponse & {
      usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
    };
    if (process.env.NODE_ENV !== "production" && out.usage) {
      const u = out.usage;
      console.info(`Claude (${task}, ${model}): in ${u.input_tokens} · cache läst ${u.cache_read_input_tokens ?? 0} · cache skriven ${u.cache_creation_input_tokens ?? 0} · ut ${u.output_tokens}`);
    }
    return out;
  } catch (e) {
    console.error(`Claude (${task}):`, e instanceof Error ? e.message : e);
    return null;
  }
}
