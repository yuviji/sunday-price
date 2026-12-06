import { STALE_AFTER_MS } from "./constants.ts";

/** A shown quote older than 2 minutes gets the stale banner and a Refresh button. */
export function isStale(quotedAt: string, now: number = Date.now()): boolean {
  const at = Date.parse(quotedAt);
  return !Number.isFinite(at) || now - at > STALE_AFTER_MS;
}
