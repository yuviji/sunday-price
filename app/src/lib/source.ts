// Whose holdings a page shows: a wallet pasted as ?wallet=. Safe to import in the browser.
import { isAddress } from "./base58.ts";
import type { Ticker } from "./constants.ts";

export type Source = { kind: "wallet"; address: string };

/** `?wallet=` as a Source, or why it isn't one. Empty means no wallet yet (source null). */
export function parseSource(wallet: string | null | undefined): { ok: true; source: Source | null } | { ok: false; message: string; typed: string } {
  const typed = (wallet ?? "").trim();
  if (!typed) return { ok: true, source: null };
  if (!isAddress(typed)) return { ok: false, typed, message: "That isn't a Solana address." };
  return { ok: true, source: { kind: "wallet", address: typed } };
}

export function holdingsHref(source: Source | null, ticker?: Ticker): string {
  const path = ticker ? `/holdings/${ticker}` : "/holdings";
  return source ? `${path}?wallet=${source.address}` : path;
}
