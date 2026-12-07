// What the share link vouches for: this name, this Friday amount, this figure (in cents) quoted at this time.
// Only the server that quoted the figure signs it (getAnswer); the card route verifies and draws it as signed.
if (typeof window !== "undefined") throw new Error("share-sign.ts is server only");
import type { Ticker } from "./constants.ts";
import { usd } from "./format.ts";
import { signFields, verifyFields } from "./sign.ts";

const PURPOSE = "share-card";

export type ShareSig = { at: number; f: number; s: string };

/** The figure as the page shows it, in whole cents: the same rounding as `usd`, so card and page cannot differ. */
export const figureCents = (outUsdc: number): number => Math.round(Number(usd(outUsdc).replace(/[$,]/g, "")) * 100);

const fields = (ticker: Ticker, amount: number, f: number, at: number) => [ticker, amount.toFixed(2), f, at] as const;

/** A signature for a figure this server just quoted, or null (no secret, or nothing sensible to sign). */
export function signShare(ticker: Ticker, amount: number, outUsdc: number, at: number | null): ShareSig | null {
  if (at === null) return null;
  const f = figureCents(outUsdc);
  if (!(f > 0)) return null;
  const s = signFields(PURPOSE, fields(ticker, amount, f, at));
  return s ? { at, f, s } : null;
}

/** The signed cents from a link's `f`, `at` and `s`, or null when the signature does not hold for exactly these values. */
export function verifyShare(ticker: Ticker, amount: number, rawF: string | null | undefined, at: number, s: string | null | undefined): number | null {
  if (!rawF || !/^[1-9]\d{0,11}$/.test(rawF)) return null;
  const f = Number(rawF);
  return verifyFields(PURPOSE, fields(ticker, amount, f, at), s) ? f : null;
}
