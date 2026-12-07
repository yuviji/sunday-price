// Whose holdings a page shows: the sample basket, or a wallet pasted as ?wallet=. Safe to import in the browser.
import { isAddress } from "./base58.ts";
import type { Ticker } from "./constants.ts";

export type Source = { kind: "sample" } | { kind: "wallet"; address: string };

/** `?wallet=` as a Source, or why it isn't one. Empty means the sample. */
export function parseSource(wallet: string | null | undefined): { ok: true; source: Source } | { ok: false; message: string; typed: string } {
  const typed = (wallet ?? "").trim();
  if (!typed) return { ok: true, source: { kind: "sample" } };
  if (!isAddress(typed)) return { ok: false, typed, message: "That isn't a Solana address. It should be 32 to 44 letters and numbers." };
  return { ok: true, source: { kind: "wallet", address: typed } };
}

export function holdingsHref(source: Source, ticker?: Ticker): string {
  const path = ticker ? `/holdings/${ticker}` : "/holdings";
  return source.kind === "wallet" ? `${path}?wallet=${source.address}` : path;
}
