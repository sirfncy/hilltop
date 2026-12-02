import type { McpContext } from "./access";
import { findTool, TOOLS } from "./tools";

/** Verktyg som styrs av ett reglage under Inställningar → Integrationer. */
const TOOL_FEATURE: Record<string, "claude_time" | "claude_tasks"> = {
  report_time: "claude_time",
  create_task: "claude_tasks",
  update_task_status: "claude_tasks",
};

/**
 * MCP över JSON-RPC 2.0 (transporten "Streamable HTTP", utan strömning –
 * varje anrop får ett vanligt JSON-svar).
 */

export const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
export const LATEST_VERSION = "2025-06-18";

export type JsonRpcId = string | number | null;
export type JsonRpcRequest = { jsonrpc: "2.0"; id?: JsonRpcId; method: string; params?: Record<string, unknown> };
export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

export const ERR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  unauthorized: -32001,
  unavailable: -32002,
} as const;

export function rpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function isRequest(msg: unknown): msg is JsonRpcRequest {
  return (
    typeof msg === "object" &&
    msg !== null &&
    (msg as { jsonrpc?: unknown }).jsonrpc === "2.0" &&
    typeof (msg as { method?: unknown }).method === "string"
  );
}

const INSTRUCTIONS =
  "Hilltop är ett verktyg för projekt, ärenden och tidrapportering. Ärenden har nycklar som HIL-12 " +
  "(projektets nyckel + nummer). Använd search_tasks eller my_tasks för att hitta rätt ärende innan du " +
  "rapporterar tid eller ändrar status, och fråga användaren om flera ärenden matchar.";

/** Hanterar ett JSON-RPC-meddelande. Returnerar null för notiser (inget svar). */
export async function handleMessage(ctx: McpContext, msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const isNotification = msg.id === undefined;
  const id = msg.id ?? null;

  if (isNotification) return null; // t.ex. notifications/initialized

  switch (msg.method) {
    case "initialize": {
      const requested = msg.params?.protocolVersion;
      const protocolVersion =
        typeof requested === "string" && SUPPORTED_VERSIONS.includes(requested) ? requested : LATEST_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: "hilltop", title: "Hilltop", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        },
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
        },
      };

    case "tools/call": {
      const name = msg.params?.name;
      const args = msg.params?.arguments ?? {};
      const tool = typeof name === "string" ? findTool(name) : undefined;
      if (!tool) return rpcError(id, ERR.invalidParams, `Okänt verktyg: ${String(name)}`);
      if (typeof args !== "object" || args === null || Array.isArray(args)) {
        return rpcError(id, ERR.invalidParams, "arguments ska vara ett objekt");
      }
      // Användaren kan ha slagit av funktionen under Inställningar → Integrationer
      const feature = TOOL_FEATURE[tool.name];
      if (feature) {
        const { data } = await ctx.db.from("user_settings").select("integrations").eq("user_id", ctx.userId).maybeSingle();
        if ((data?.integrations as Record<string, boolean> | null)?.[feature] === false) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: "Det här är avstängt i Hilltop (Inställningar → Integrationer → Claude)." }],
              isError: true,
            },
          };
        }
      }
      try {
        const res = await tool.run(ctx, args as Record<string, unknown>);
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: res.text }], isError: Boolean(res.isError) },
        };
      } catch {
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: "Något gick fel i Hilltop. Försök igen." }], isError: true },
        };
      }
    }

    default:
      return rpcError(id, ERR.methodNotFound, `Okänd metod: ${msg.method}`);
  }
}
