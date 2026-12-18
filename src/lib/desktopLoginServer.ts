import { createHash } from "node:crypto";

/** Så sparas appens kod i databasen (desktop_logins) – den som läser tabellen kan inte använda raderna. Bara på servern. */
export const desktopStateHash = (state: string) => createHash("sha256").update(state).digest("hex");
