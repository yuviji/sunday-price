// One answer for one name and one Friday amount: Friday's reference, a live Jupiter sell quote for the
// tokens that amount bought, CoinGecko's price and name, the pool's liquidity, and the session clock.
// Server only. Every number comes from the committed Friday file or a live call made here.
import { TOKENS, type Ticker } from "./constants.ts";
import { cachedMarkets, type CoinInfo } from "./coingecko.ts";
import { FRIDAY_FILE, fridayRef, noTradeInWindow, type OnchainFile, rawInFor, sharesFor } from "./friday.ts";
import { type Gap, splitGap } from "./gap.ts";
import { cachedPool, type PoolInfo } from "./geckoterminal.ts";
import { type Fetcher, cachedSellQuote, type QuoteOutcome, sellQuote } from "./jupiter.ts";
import { type SessionClock, sessionClock } from "./session.ts";
import { cachedMint, multiplierNow, rawForShares } from "./solana.ts";

export type FridayView =
  | { ok: true; priceUiShare: number; candleStartPt: string; multiplier: number; pool: { address: string; name: string; dex: string }; shares: number }
  /** noTrade: the rule found no trade in 12:55–1:00 PM PT. Otherwise the reference couldn't be verified. */
  | { ok: false; reason: string; noTrade: boolean };

export type QuoteView = QuoteOutcome | { kind: "not_sized"; detail: string; quotedAt: string };

export type Answer = {
  ticker: Ticker;
  amount: number;
  coin: CoinInfo | null;
  /** Why CoinGecko data is missing, in plain words, or null. */
  coinMissing: string | null;
  friday: FridayView;
  /** Raw token units sold, as a decimal string. */
  rawIn: string | null;
  /** How rawIn was sized: Friday's candle, or (no Friday price) CoinGecko's price now. */
  sizedBy: "friday" | "coingecko_now" | null;
  sharesNow: number | null;
  quote: QuoteView;
  /** Proceeds against the Friday amount, when both exist: price drift, plus the sale's own impact when real. */
  gap: Gap | null;
  pool:
    | { which: "route"; info: PoolInfo; routeLabel: string | null }
    | { which: "deepest"; info: PoolInfo; routeLabel: string | null }
    | { which: "missing"; detail: string; routeLabel: string | null };
  session: SessionClock;
  fixture: Fixture | null;
};

export const FIXTURES = ["unavailable", "cant-sell", "api-error", "stale"] as const;
export type Fixture = (typeof FIXTURES)[number];

/** Test states for screenshots and checks. Never available in a production build. */
export function fixturesEnabled(): boolean {
  return process.env.NODE_ENV !== "production";
}

export function parseFixture(value: string | null | undefined): Fixture | null {
  if (!value || !fixturesEnabled()) return null;
  return (FIXTURES as readonly string[]).includes(value) ? (value as Fixture) : null;
}

/** The committed file with one name's Friday candle removed, so the real rule rejects it. */
export function fileWithoutCandle(ticker: Ticker, file: OnchainFile = FRIDAY_FILE): OnchainFile {
  const row = file.tickers[ticker];
  return { ...file, tickers: { ...file.tickers, [ticker]: { ...row, candle: null, pass: false } } };
}

/** Jupiter's real reply body for an amount it cannot route (seen for amount=0 on Dec 5). */
const NO_ROUTE_REPLY: Fetcher = async () => ({
  status: 400,
  json: { error: "No routes found", errorCode: "NO_ROUTES_FOUND" },
  text: '{"error":"No routes found","errorCode":"NO_ROUTES_FOUND"}',
  error: null,
  at: new Date().toISOString(),
});
const OUTAGE_REPLY: Fetcher = async () => ({ status: 503, json: null, text: "Service Unavailable", error: null, at: new Date().toISOString() });

function quoteFor(mint: string, rawIn: bigint, ticker: Ticker, fixture: Fixture | null): Promise<QuoteOutcome> {
  if (fixture === "cant-sell") return sellQuote(mint, rawIn, ticker, NO_ROUTE_REPLY);
  if (fixture === "api-error") return sellQuote(mint, rawIn, ticker, OUTAGE_REPLY);
  return cachedSellQuote(mint, rawIn, ticker);
}

async function poolFor(quote: QuoteView, deepest: string | undefined): Promise<Answer["pool"]> {
  const hop = quote.kind === "ok" ? quote.route[0] : undefined;
  const routeLabel = hop?.label ?? null;
  if (hop?.ammKey) {
    const r = await cachedPool(hop.ammKey);
    if (r.ok) return { which: "route", info: r.pool, routeLabel };
  }
  if (deepest) {
    const r = await cachedPool(deepest);
    if (r.ok) return { which: "deepest", info: r.pool, routeLabel };
    return { which: "missing", detail: `GeckoTerminal did not return pool data (${r.detail})`, routeLabel };
  }
  return { which: "missing", detail: "no pool on record", routeLabel };
}

export async function getAnswer(ticker: Ticker, amount: number, fixture: Fixture | null = null): Promise<Answer> {
  const { mint } = TOKENS[ticker];
  const file = fixture === "unavailable" ? fileWithoutCandle(ticker) : FRIDAY_FILE;
  const ref = fridayRef(ticker, file);
  const marketsP = cachedMarkets();
  const sessionP = sessionClock();

  let friday: FridayView;
  let rawIn: bigint | null = null;
  let sizedBy: Answer["sizedBy"] = null;
  let sharesNow: number | null = null;
  let quoteP: Promise<QuoteView>;

  if (ref.ok) {
    rawIn = rawInFor(amount, ref.closeUsdPerRawToken);
    sizedBy = "friday";
    friday = { ok: true, priceUiShare: ref.priceUiShare, candleStartPt: ref.candleStartPt, multiplier: ref.multiplier, pool: ref.pool, shares: sharesFor(amount, ref.priceUiShare) };
    quoteP = quoteFor(mint, rawIn, ticker, fixture);
  } else {
    console.warn(`[friday] ${ticker}: ${ref.reason}`);
    friday = { ok: false, reason: ref.reason, noTrade: noTradeInWindow(ref.reason) };
    // No Friday price: size "$amount of TICKER now" from CoinGecko's price per share (film.py raw_amount).
    quoteP = (async (): Promise<QuoteView> => {
      const [markets, mintInfo] = await Promise.all([marketsP, cachedMint(mint)]);
      const price = markets.ok ? markets.coins[ticker]?.priceUsd : null;
      const mult = mintInfo.ok ? multiplierNow(mintInfo.info) : null;
      const at = new Date().toISOString();
      if (!price) return { kind: "not_sized", detail: `CoinGecko's price for ${ticker} is missing right now, so we can't size the sale.`, quotedAt: at };
      if (!mintInfo.ok || !mult) return { kind: "not_sized", detail: `Couldn't read ${ticker}'s share multiplier from Solana right now, so we can't size the sale.`, quotedAt: at };
      sharesNow = amount / price;
      rawIn = rawForShares(sharesNow, mult, mintInfo.info.decimals);
      sizedBy = "coingecko_now";
      return quoteFor(mint, rawIn, ticker, fixture);
    })();
  }

  const quote = await quoteP;
  const [markets, session, pool] = await Promise.all([marketsP, sessionP, poolFor(quote, FRIDAY_FILE.tickers[ticker]?.pool?.address)]);
  const coin = markets.ok ? markets.coins[ticker] ?? null : null;
  const coinMissing = coin ? null : markets.ok ? `CoinGecko returned no data for ${ticker}` : `CoinGecko didn't answer (${markets.detail})`;
  if (coinMissing) console.warn(`[coingecko] ${coinMissing}`);
  if (quote.kind === "unavailable") console.warn(`[jupiter] ${ticker} quote unavailable: ${quote.detail}`);

  return {
    ticker,
    amount,
    coin,
    coinMissing,
    friday,
    rawIn: rawIn === null ? null : String(rawIn),
    sizedBy,
    sharesNow,
    quote,
    gap: friday.ok && quote.kind === "ok" ? splitGap(quote.outUsdc, amount, quote.priceImpactPct) : null,
    pool,
    session,
    fixture,
  };
}
