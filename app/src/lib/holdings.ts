// Holdings (scope B flow 2): a fixed sample basket, or a real wallet read from Solana, each holding priced two
// ways side by side (CoinGecko's market price, Jupiter's quote for the whole balance) with Friday's on-chain
// value for the same tokens under them. The two figures are never subtracted. Server only.
import { TICKERS, TOKENS, type Ticker, XSTOCK_DECIMALS } from "./constants.ts";
import { cachedMarkets, type Markets } from "./coingecko.ts";
import { FRIDAY_FILE, fridayRef, noTradeInWindow, type OnchainFile } from "./friday.ts";
import { cachedSellQuote, type QuoteOutcome } from "./jupiter.ts";
import { cachedBalances, cachedMints, type MintNow, rawForShares, sharesForRaw } from "./solana.ts";
import { figureCents } from "./share-sign.ts";
import type { Source } from "./source.ts";
import { atOf } from "./share.ts";
import { mintTicket } from "./ticket.ts";

/** The sample basket, in shares as a wallet shows them. Not anyone's wallet. */
export const SAMPLE: { ticker: Ticker; shares: number }[] = [
  { ticker: "NVDAx", shares: 5 },
  { ticker: "TSLAx", shares: 2 },
  { ticker: "AAPLx", shares: 2 },
  { ticker: "SPYx", shares: 1 },
];

export type FridayValue =
  | { ok: true; usd: number; candleStartPt: string; poolAddress: string }
  | { ok: false; noTrade: boolean };

export type Holding = {
  ticker: Ticker;
  raw: string;
  shares: number;
  /** CoinGecko's current_price is per share as wallets show it, not per raw token (app/DESIGN-REVIEW.md, Holdings, Dec 6). */
  priceUsd: number | null;
  marketUsd: number | null;
  /** CoinGecko's image for the token, when it answered. */
  image: string | null;
  quote: QuoteOutcome;
  friday: FridayValue;
};

export type HoldingsResult =
  | { ok: true; source: Source; holdings: Holding[]; coinMissing: string | null; checkedAt: string }
  | { ok: false; source: Source; reason: string };

/** Market price: shares × CoinGecko's per-share price. */
export function marketValue(shares: number, priceUsd: number | null | undefined): number | null {
  return priceUsd ? shares * priceUsd : null;
}

/** Friday's on-chain value of the same raw tokens: raw tokens × the Friday candle's close per raw token. */
export function fridayValue(ticker: Ticker, raw: bigint, file: OnchainFile = FRIDAY_FILE): FridayValue {
  const ref = fridayRef(ticker, file);
  if (!ref.ok) return { ok: false, noTrade: noTradeInWindow(ref.reason) };
  return { ok: true, usd: (Number(raw) / 10 ** XSTOCK_DECIMALS) * ref.closeUsdPerRawToken, candleStartPt: ref.candleStartPt, poolAddress: ref.pool.address };
}

export function sampleRaw(shares: number, mint: MintNow): bigint {
  return rawForShares(shares, mint.multiplier, mint.decimals);
}

function coinMissingLine(markets: Markets): string | null {
  return markets.ok ? null : "CoinGecko didn't answer, so the market price is missing.";
}

export async function getHoldings(source: Source, only?: Ticker): Promise<HoldingsResult> {
  const marketsP = cachedMarkets();
  const mints = await cachedMints();
  if (!mints.ok) {
    console.warn(`[holdings] mints: ${mints.detail}`);
    return { ok: false, source, reason: "We couldn't read the stock tokens' share multipliers from Solana right now. Try again in a minute." };
  }

  let bag: { ticker: Ticker; raw: bigint }[];
  if (source.kind === "sample") {
    bag = SAMPLE.map((s) => ({ ticker: s.ticker, raw: sampleRaw(s.shares, mints.mints[s.ticker]) }));
  } else {
    const read = await cachedBalances(source.address);
    if (!read.ok) {
      console.warn(`[holdings] balances ${source.address}: ${read.detail}`);
      return {
        ok: false,
        source,
        reason: read.rateLimited ? "Solana's public server is busy. Try again in a minute." : "We couldn't read this wallet from Solana right now. Try again in a minute.",
      };
    }
    bag = TICKERS.filter((t) => read.balances[t]).map((t) => ({ ticker: t, raw: read.balances[t] as bigint }));
  }
  if (only) bag = bag.filter((b) => b.ticker === only);

  const [markets, quotes] = await Promise.all([marketsP, Promise.all(bag.map((b) => cachedSellQuote(TOKENS[b.ticker].mint, b.raw, b.ticker)))]);
  const holdings = bag.map((b, i): Holding => {
    const mint = mints.mints[b.ticker];
    const shares = sharesForRaw(b.raw, mint.multiplier, mint.decimals);
    const priceUsd = markets.ok ? (markets.coins[b.ticker]?.priceUsd ?? null) : null;
    return { ticker: b.ticker, raw: String(b.raw), shares, priceUsd, marketUsd: marketValue(shares, priceUsd), image: markets.ok ? (markets.coins[b.ticker]?.image ?? null) : null, quote: quotes[i], friday: fridayValue(b.ticker, b.raw) };
  });
  for (const h of holdings) if (h.quote.kind === "unavailable") console.warn(`[jupiter] ${h.ticker} quote unavailable: ${h.quote.detail}`);
  return { ok: true, source, holdings, coinMissing: coinMissingLine(markets), checkedAt: new Date().toISOString() };
}

/** Monday's receipt links for this holding's tokens, signed from the quote this page just got. Null without a figure or a secret. */
export function holdingTickets(h: Holding, source: Source): { keep: string; notSent: string } | null {
  if (h.quote.kind !== "ok") return null;
  const at = atOf(h.quote.quotedAt);
  if (at === null) return null;
  const base = { ticker: h.ticker, raw: h.raw, fridayCents: null, quoteCents: figureCents(h.quote.outUsdc), at, txSig: null, ...(source.kind === "sample" ? { sampleBasket: true } : {}) } as const;
  const keep = mintTicket({ ...base, choice: "keep" });
  const notSent = mintTicket({ ...base, choice: "not-sent" });
  return keep && notSent ? { keep, notSent } : null;
}
