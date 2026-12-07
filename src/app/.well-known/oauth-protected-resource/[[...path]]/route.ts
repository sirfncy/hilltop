import type { NextRequest } from "next/server";
import { jsonResponse } from "@/lib/mcp/oauth";

/** Berättar för Claude var man loggar in för att nå /api/mcp. */
export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  return jsonResponse({
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
  });
}
