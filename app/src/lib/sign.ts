// HMAC-SHA256 tokens over a purpose and a list of fields, for links we hand out and later trust (the share card now,
// the Monday receipt later). Server only. The secret is SHARE_HMAC_SECRET; without a long enough one nothing is
// signed and nothing verifies, and neither call throws.
import { createHmac, timingSafeEqual } from "node:crypto";

export const MIN_SECRET_CHARS = 32;
/** Bumped if the canonical string ever changes, so old tokens stop verifying instead of meaning something else. */
const VERSION = "v1";

function secret(): string | null {
  const s = process.env.SHARE_HMAC_SECRET;
  return s && s.length >= MIN_SECRET_CHARS ? s : null;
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
  const want = mac(key, purpose, fields);
  return given.length === want.length && timingSafeEqual(given, want);
}
