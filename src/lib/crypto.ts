import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Kryptering av hemligheter som måste sparas i databasen (t.ex. Googles refresh-token).
 * AES-256-GCM med nyckeln TOKEN_ENCRYPTION_KEY (32 slumpade byte, base64). Den ligger bara på servern,
 * så den som får tag i databasen ensam kan inte använda värdena.
 * Gamla, okrypterade värden läses som de är och krypteras nästa gång de används.
 *
 * Skapa en nyckel:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */
const PREFIX = "enc:v1:";

function getKey(): Buffer | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY måste vara 32 byte (base64).");
  return key;
}

export const encryptionConfigured = () => Boolean(process.env.TOKEN_ENCRYPTION_KEY);

export const isEncrypted = (value: string) => value.startsWith(PREFIX);

export function encryptSecret(plain: string): string {
  const key = getKey();
  if (!key) {
    // I produktion sparar vi aldrig en hemlighet okrypterad
    if (process.env.NODE_ENV === "production") throw new Error("TOKEN_ENCRYPTION_KEY saknas");
    return plain;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(stored: string): string {
  if (!isEncrypted(stored)) return stored;
  const key = getKey();
  if (!key) throw new Error("TOKEN_ENCRYPTION_KEY saknas");
  const [iv, tag, data] = stored.slice(PREFIX.length).split(".").map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
