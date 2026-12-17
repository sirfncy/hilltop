import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { DESKTOP_STATE_COOKIE } from "@/lib/desktopLogin";

/** Steg 1 (i Mac-appen): en slumpad kod sparas i appen, sedan väntsidan som öppnar webbläsaren. */
export function GET(request: NextRequest) {
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(new URL(`/auth/desktop/vantar?state=${state}`, request.nextUrl.origin));
  res.cookies.set(DESKTOP_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: "lax", path: "/auth/desktop", maxAge: 900 });
  return res;
}
