// One answer for one name and one Friday amount: Friday's reference, a live Jupiter sell quote for the
// tokens that amount bought, CoinGecko's price and name, the pool's liquidity, and the session clock.
// Server only. Every number comes from the committed Friday file or a live call made here.
import { TICKERS, TOKENS, type Ticker } from "./constants.ts";
import { cachedMarkets, type CoinInfo } from "./coingecko.ts";
import { FRIDAY_FILE, fridayRef, noTradeInWindow, type OnchainFile, rawInFor, sharesFor } from "./friday.ts";
import { type Gap, gapFor } from "./gap.ts";
import { lookupPools, type PoolInfo, type PoolLookup } from "./geckoterminal.ts";
import { missingPoolLine, type RouteLook } from "./copy.ts";
import { type Fetcher, cachedSellQuote, type QuoteOutcome, sellQuote } from "./jupiter.ts";
import { atOf, shareAmount } from "./share.ts";
import { figureCents, type ShareSig, signShare } from "./share-sign.ts";
import { type SessionClock, sessionClock } from "./session.ts";
import { cachedMint, multiplierNow, rawForShares } from "./solana.ts";
import { mintTicket } from "./ticket.ts";

export type FridayView =
  | { ok: true; priceUiShare: number; candleStartPt: string; multiplier: number; pool: { address: string; name: string; dex: string }; shares: number }
  /** noTrade: the rule found no trade in 12:55–1:00 PM PT. Otherwise the reference couldn't be verified. */
  | { ok: false; reason: string; noTrade: boolean };

export type QuoteView = QuoteOutcome | { kind: "not_sized"; detail: string; quotedAt: string };

export type Answer = {
  ticker: Ticker;
  amount: number;
  coin: CoinInfo | null;
  /** Why CoinGecko data is missing, as a plain sentence, or null. */
  coinMissing: string | null;
  friday: FridayView;
  /** Raw token units sold, as a decimal string. */
  rawIn: string | null;
  /** How rawIn was sized: Friday's candle, or (no Friday price) CoinGecko's price now. */
  sizedBy: "friday" | "coingecko_now" | null;
  sharesNow: number | null;
  quote: QuoteView;
  /** Proceeds against the Friday amount, with CoinGecko's move since Friday and Jupiter's impact beside it. */
  gap: Gap | null;
  /**
   * route: the first pool on Jupiter's route that sells this token and has a GeckoTerminal reserve, with
   * Jupiter's name for its exchange, so it matches the route the page names.
   * deepest: Friday's pool, when no route pool has one; look says why the route's pools gave no number.
   * missing: detail is a plain sentence for the page; the technical reason goes to the server log.
   */
  pool:
    | { which: "route"; info: PoolInfo; label: string }
    | { which: "deepest"; info: PoolInfo; look: RouteLook }
    | { which: "missing"; detail: string };
  session: SessionClock;
  fixture: Fixture | null;
  /**
   * Our signature over the figure this answer shows (name, amount, cents, quote time), for the Share on X link. Only
   * made here, for a figure we quoted ourselves; null when there is no figure, a test state, or no secret.
   */
  share: ShareSig | null;
  /**
   * The signed link to Monday's receipt for keeping the tokens this answer sized, made from this answer's own quote
   * (tokens, Friday amount, cents, quote time). Null with no figure, a test state, no Friday bag, or no secret.
   */
  keepTicket: string | null;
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

const FRIDAY_POOLS = TICKERS.map((t) => FRIDAY_FILE.tickers[t]?.pool?.address).filter((a): a is string => !!a);

/** Route pools looked up per answer, in one GeckoTerminal call with the Friday pools not already remembered. */
export const MAX_ROUTE_POOLS = 2;

/**
 * Which pool the liquidity sentence names, from GeckoTerminal's answers. A route pool with a reserve wins;
 * otherwise Friday's pool, with a note on why the route gave no number: GeckoTerminal answered without one,
 * or the call failed. The two are never worded alike.
 */
export function pickPool(routeKeys: string[], labels: Map<string, string>, deepest: string | undefined, found: Map<string, PoolLookup>): Answer["pool"] {
  for (const key of routeKeys) {
    const r = found.get(key);
    if (r?.status === "ok" && r.pool.reserveUsd !== null) return { which: "route", info: r.pool, label: labels.get(key) ?? "" };
  }
  const routeFailed = routeKeys.some((key) => found.get(key)?.status === "failed");
  const look: RouteLook = { pools: routeKeys.length, failed: routeFailed };
  const r = deepest ? found.get(deepest) : undefined;
  if (r?.status === "ok") return { which: "deepest", info: r.pool, look };
  const asked = new Set(deepest ? [...routeKeys, deepest] : routeKeys).size;
  return { which: "missing", detail: missingPoolLine(look, !deepest ? "none" : r?.status === "unlisted" ? "unlisted" : "failed", asked) };
}

async function poolFor(quote: QuoteView, mint: string, deepest: string | undefined): Promise<Answer["pool"]> {
  const route = quote.kind === "ok" ? quote.route : [];
  const labels = new Map(route.filter((hop) => hop.inputMint === mint && hop.ammKey).map((hop) => [hop.ammKey, hop.label]));
  const keys = [...labels.keys()].slice(0, MAX_ROUTE_POOLS);
  // Every name's Friday pool rides along on the first call, so later names need only their route pools.
  const found = await lookupPools([...keys, ...(deepest ? [deepest] : []), ...FRIDAY_POOLS]);
  return pickPool(keys, labels, deepest, found);
}

/** What the figure rests on: Friday's reference (or why there is none), the raw tokens sold, and the live Jupiter quote. */
export type Sized = Pick<Answer, "friday" | "rawIn" | "sizedBy" | "sharesNow" | "quote">;

/**
 * The sale the page and the share card both quote: Friday's bag when the reference passes, otherwise the
 * amount at CoinGecko's price now, then one (cached) Jupiter sell quote for it.
 */
export async function sizeAndQuote(
  ticker: Ticker,
  amount: number,
  fixture: Fixture | null = null,
  marketsP: ReturnType<typeof cachedMarkets> = cachedMarkets(),
): Promise<Sized> {
  const { mint } = TOKENS[ticker];
  const file = fixture === "unavailable" ? fileWithoutCandle(ticker) : FRIDAY_FILE;
  const ref = fridayRef(ticker, file);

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
      if (!price) return { kind: "not_sized", detail: `CoinGecko's price for ${ticker} is missing right now, so we can't work out how much to sell.`, quotedAt: at };
      if (!mintInfo.ok || !mult) return { kind: "not_sized", detail: `We couldn't read ${ticker}'s share multiplier from Solana right now, so we can't work out how much to sell.`, quotedAt: at };
      sharesNow = amount / price;
      rawIn = rawForShares(sharesNow, mult, mintInfo.info.decimals);
      sizedBy = "coingecko_now";
      return quoteFor(mint, rawIn, ticker, fixture);
    })();
  }

  const quote = await quoteP;
  return { friday, rawIn: rawIn === null ? null : String(rawIn), sizedBy, sharesNow, quote };
}

function keepTicketFor(ticker: Ticker, amount: number, sizedByFriday: boolean, rawIn: string | null, quote: QuoteView, fixture: Fixture | null): string | null {
  const at = quote.kind === "ok" ? atOf(quote.quotedAt) : null;
  if (!sizedByFriday || !rawIn || quote.kind !== "ok" || at === null || fixture) return null;
  return mintTicket({ ticker, raw: rawIn, fridayCents: Math.round(amount * 100), quoteCents: figureCents(quote.outUsdc), at, choice: "keep", txSig: null });
}

export async function getAnswer(ticker: Ticker, amount: number, fixture: Fixture | null = null): Promise<Answer> {
  const { mint } = TOKENS[ticker];
  const marketsP = cachedMarkets();
  const sessionP = sessionClock();
  const { friday, rawIn, sizedBy, sharesNow, quote } = await sizeAndQuote(ticker, amount, fixture, marketsP);
  const [markets, session, pool] = await Promise.all([marketsP, sessionP, poolFor(quote, mint, FRIDAY_FILE.tickers[ticker]?.pool?.address)]);
  const coin = markets.ok ? markets.coins[ticker] ?? null : null;
  const coinMissing = coin ? null : markets.ok ? `CoinGecko returned no data for ${ticker}.` : "CoinGecko didn't answer.";
  if (coinMissing) console.warn(`[coingecko] ${markets.ok ? coinMissing : markets.detail}`);
  if (quote.kind === "unavailable") console.warn(`[jupiter] ${ticker} quote unavailable: ${quote.detail}`);

  return {
    ticker,
    amount,
    coin,
    coinMissing,
    friday,
    rawIn,
    sizedBy,
    sharesNow,
    quote,
    gap: friday.ok && quote.kind === "ok" ? gapFor(quote.outUsdc, amount, friday.priceUiShare, coin?.priceUsd, quote.priceImpactPct) : null,
    pool,
    session,
    fixture,
    share: friday.ok && quote.kind === "ok" && !fixture && shareAmount(amount) === amount ? signShare(ticker, amount, quote.outUsdc, atOf(quote.quotedAt)) : null,
    keepTicket: keepTicketFor(ticker, amount, friday.ok && sizedBy === "friday", rawIn, quote, fixture),
  };
}
