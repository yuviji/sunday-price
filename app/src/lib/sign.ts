// HMAC-SHA256 tokens over a purpose and a list of fields, for links we hand out and later trust (the share card now,
// the Monday receipt later). Server only. The secret is SHARE_HMAC_SECRET; without a long enough one nothing is
// signed and nothing verifies, and neither call throws.
// Server only: it holds the secret. node --test cannot load the `server-only` package (it throws outside Next's
// react-server condition), so the guard is a runtime check; a client bundle also fails on node:crypto.
if (typeof window !== "undefined") throw new Error("sign.ts is server only");
import { createHmac, timingSafeEqual } from "node:crypto";

export const MIN_SECRET_CHARS = 32;
/** Bumped if the canonical string ever changes, so old tokens stop verifying instead of meaning something else. */
const VERSION = "v1";

let warned = false;
function secret(): string | null {
  const s = process.env.SHARE_HMAC_SECRET;
  if (s && s.length >= MIN_SECRET_CHARS) return s;
  if (!warned && process.env.VERCEL_ENV === "production") {
    warned = true;
    console.warn(`[sign] SHARE_HMAC_SECRET is missing or shorter than ${MIN_SECRET_CHARS} characters: share links will carry no figure.`);
  }
  return null;
}

/** True when this deployment can sign (a long enough secret is set). */
export const canSign = (): boolean => secret() !== null;

/** One unambiguous string: a JSON array, so no field can run into its neighbour. */
const canonical = (purpose: string, fields: readonly (string | number)[]) => JSON.stringify([VERSION, purpose, ...fields.map(String)]);

const mac = (key: string, purpose: string, fields: readonly (string | number)[]) => createHmac("sha256", key).update(canonical(purpose, fields)).digest();

/** base64url token for these fields, or null when there is no usable secret. */
export function signFields(purpose: string, fields: readonly (string | number)[]): string | null {
  const key = secret();
  return key ? mac(key, purpose, fields).toString("base64url") : null;
}

/** Constant-time check. False for a missing secret, a missing or malformed token, or any changed field. */
export function verifyFields(purpose: string, fields: readonly (string | number)[], token: string | null | undefined): boolean {
  const key = secret();
  if (!key || !token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const given = Buffer.from(token, "base64url");
  if (given.toString("base64url") !== token) return false; // one spelling per MAC: the last character's spare bits must be zero
  const want = mac(key, purpose, fields);
  return given.length === want.length && timingSafeEqual(given, want);
}
