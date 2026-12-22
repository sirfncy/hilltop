import type { McpContext } from "./access";
import { findTool, TOOLS } from "./tools";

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

/**
 * Verktyg som bara teamet får använda. Många av dem läser med full behörighet och sköter åtkomsten själva –
 * den här spärren ser till att en kund aldrig når tid, pengar, planering eller andra kunders uppgifter den vägen.
 */
const STAFF_ONLY = new Set([
  "report_time", "my_time", "pending_time", "approve_time", "edit_time",
  "quick_tasks", "add_quick_task", "complete_quick_task", "delete_quick_task", "move_quick_task",
  "invoices", "project_finance", "allocation", "allocate",
  "who_is_away", "my_absence", "request_absence", "manage_absence",
  "manage_user", "create_customer", "update_customer", "customer_member", "subproject", "add_customer_link",
  "prospects", "create_prospect", "update_prospect", "prospect_to_customer",
  "support_queue", "my_schedule", "book_meeting", "plan_task", "sprint",
  // Den öppna vägen till alla appens funktioner: kunder har de egna verktygen för ärenden och kommentarer
  "app_actions", "find", "run_action",
]);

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
  "Hilltop är ett verktyg för projekt (kunder), ärenden och tidrapportering. Ärenden har nycklar som HIL-12 " +
  "(projektets nyckel + nummer). Tid rapporteras på ett ärende ELLER direkt på ett projekt med en kommentar – " +
  "ett ärende behövs aldrig för att rapportera tid, så skapa inga ärenden bara för det. Var snabb: anropa " +
  "report_time, update_task_status och create_task direkt med det användaren skrev (nyckel, del av titeln eller " +
  "projektnamn) utan att söka först – verktygen slår upp själva och returnerar alternativen om flera matchar. " +
  "Fråga bara användaren när något verkligen är oklart (t.ex. flera träffar). Snabbuppgifter är användarens " +
  "privata att göra-lista i Mitt arbete (utan projekt) och är något annat än ärenden: använd quick_tasks, " +
  "add_quick_task och complete_quick_task för dem. Kunder och projekt är samma sak i Hilltop (sidan heter Kunder). " +
  "Välj verktyg efter frågan: get_task/update_task/add_comment för ett ärende, my_schedule för veckoplan och möten, " +
  "my_inbox för notiser, who_is_away och my_absence för ledighet och semester, project_overview för en kunds " +
  "sprintar, epics, releaser, dokument och anteckningar, notes/create_note för anteckningar, prospects/update_prospect " +
  "för säljtratten, support_queue för support, allocation för planerade timmar, project_finance för budget och " +
  "fakturor, och pending_time/approve_time för tidsförslag som väntar på godkännande. Allt användaren får göra i appen går " +
  "också att göra här, med samma behörigheter: create_customer/update_customer/customer_member/subproject/" +
  "add_customer_link för kunder, delete_task/add_subtask/checklist/epic/plan_task/watch_task/link_tasks för ärenden, " +
  "sprint och release, request_absence/manage_absence för frånvaro, create_prospect/prospect_to_customer, " +
  "edit_time och allocate för tid, edit_note, delete_quick_task, move_quick_task, book_meeting, manage_user och invoices. " +
  "Allt annat i appen nås via app_actions (lista), find (id:n) och run_action (kör). " +
  "Fråga inte om bekräftelse i onödan – gör det användaren ber om. Svara på svenska.";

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
      if (ctx.isCustomer && STAFF_ONLY.has(tool.name)) {
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Det här finns bara för teamet." }], isError: true } };
      }
      try {
        const res = await tool.run(ctx, args as Record<string, unknown>);
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: res.text }], isError: Boolean(res.isError) },
        };
      } catch (error) {
        console.error(`Claude-kopplingen, ${tool.name}:`, error); // syns i Vercels loggar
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
