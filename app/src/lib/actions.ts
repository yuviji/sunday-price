// The Solana Action behind "Sell for at least $Y (or not at all)" (Solana Actions spec v2.4): GET describes the
// sale, POST {account} returns Jupiter's real unsigned mainnet transaction for that wallet. We never sign or send it.
import { isAddress } from "./base58.ts";
import { isTicker, JUPITER_CREDIT, SAMPLE_WALLET, SLIPPAGE_BPS, TOKENS, type Ticker, USDC_DECIMALS } from "./constants.ts";
import { tokenCount, usdFloor } from "./format.ts";
import { buildSwap, type QuoteWithBody, sellQuoteWithBody, type Swap } from "./jupiter.ts";
import { cachedMints, readXstockBalances, sharesForRaw, type WalletRead } from "./solana.ts";
import { minOutFor } from "./tx.ts";

export const ACTION_VERSION = "2.4";
/** CAIP-2 id of Solana mainnet. */
export const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

export const ACTION_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": ACTION_VERSION,
  "X-Blockchain-Ids": SOLANA_MAINNET,
  "Cache-Control": "no-store",
};

export const ACTIONS_JSON = { rules: [{ pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] };

export type SellParams = { ticker: Ticker; raw: bigint | null; min: bigint | null };

const UINT = /^\d{1,20}$/;

/**
 * ?ticker=NVDAx[&raw=<base units>][&min=<USDC base units>]. Without raw the sale is the wallet's whole balance.
 * min is the minimum the pressed button showed: a fresh quote that would accept less is refused, never built.
 */
export function parseSellParams(q: URLSearchParams): { ok: true; params: SellParams } | { ok: false; message: string } {
  const ticker = q.get("ticker") ?? "";
  if (!isTicker(ticker)) return { ok: false, message: "Unknown stock token." };
  const rawText = q.get("raw") || null;
  const minText = q.get("min") || null;
  if (rawText !== null && (!UINT.test(rawText) || BigInt(rawText) === 0n)) return { ok: false, message: "The amount to sell must be a whole number of base units above zero." };
  if (minText !== null && !UINT.test(minText)) return { ok: false, message: "The minimum must be a whole number of USDC base units." };
  return { ok: true, params: { ticker, raw: rawText === null ? null : BigInt(rawText), min: minText === null ? null : BigInt(minText) } };
}

export function sellHref(p: SellParams): string {
  return `/api/actions/sell?ticker=${p.ticker}${p.raw === null ? "" : `&raw=${p.raw}`}${p.min === null ? "" : `&min=${p.min}`}`;
}

export type ActionGet = {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  links: { actions: { type: "transaction"; label: string; href: string }[] };
};

/** minOutRaw: the live quote's minimum, when the amount is fixed. It goes on the link's label and into its href as min. */
export function actionGet(p: SellParams, iconUrl: string, minOutRaw: string | null): ActionGet {
  const withMin = { ...p, min: minOutRaw === null ? null : BigInt(minOutRaw) };
  const linkLabel = minOutRaw === null ? (p.raw === null ? `Sell all my ${p.ticker}` : `Sell ${p.ticker}`) : `Sell for at least ${usdFloor(Number(minOutRaw) / 10 ** USDC_DECIMALS)}`;
  return {
    type: "action",
    icon: iconUrl,
    title: `Sell ${p.ticker} for USDC`,
    description: `Jupiter's live quote for your tokens. It sells for at least the amount on the button, or not at all. Not for US persons. ${JUPITER_CREDIT}.`,
    label: `Sell ${p.ticker}`,
    links: { actions: [{ type: "transaction", label: linkLabel, href: sellHref(withMin) }] },
  };
}

export type ActionPost = {
  type: "transaction";
  transaction: string;
  message: string;
  /** Not part of the spec (clients ignore extra keys): what our page shows beside the decoded transaction. */
  details: {
    ticker: Ticker;
    account: string;
    /** The team's sample wallet: built even when it holds too little, so the page can show Jupiter's real verdict. */
    sample: boolean;
    heldRaw: string;
    inAmountRaw: string;
    minOutUsdcRaw: string | null;
    /** Slippage the transaction was built with: 50 by default, tightened toward the pressed minimum. */
    slippageBps: number;
    quotedAt: string;
    lastValidBlockHeight: number | null;
    simulationError: string | null;
    simulationSlot: number | null;
  };
};

/** 409: the price moved and the fresh minimum is below the one the button showed. Nothing was built. */
export type Moved = { message: string; minOutUsdcRaw: string; outUsdcRaw: string; quotedAt: string };

/**
 * The slippage (whole basis points, 0 to 50) whose minimum, Jupiter's ceil(out × (10000 − bps) / 10000), is the
 * smallest one at or above `min`. Assumes out ≥ min.
 */
export function slippageFor(out: bigint, min: bigint): number {
  if (out <= 0n || min >= out) return 0;
  let bps = Number(((out - min) * 10_000n) / out);
  bps = Math.max(0, Math.min(SLIPPAGE_BPS, bps));
  while (bps > 0 && minOutFor(out, bps) < min) bps--;
  return bps;
}

export type PostResult =
  | { status: 200; body: ActionPost }
  | { status: 409; body: Moved }
  | { status: 400 | 422 | 503; body: { message: string } };

export type SellDeps = {
  balances: (account: string) => Promise<WalletRead>;
  shares: (ticker: Ticker, raw: bigint) => Promise<number | null>;
  quote: (ticker: Ticker, raw: bigint, slippageBps: number) => Promise<QuoteWithBody>;
  swap: (quoteBody: unknown, account: string) => Promise<Swap>;
};

const liveDeps: SellDeps = {
  balances: readXstockBalances,
  shares: async (ticker, raw) => {
    const m = await cachedMints();
    return m.ok ? sharesForRaw(raw, m.mints[ticker].multiplier, m.mints[ticker].decimals) : null;
  },
  quote: (ticker, raw, bps) => sellQuoteWithBody(TOKENS[ticker].mint, raw, ticker, undefined, bps),
  swap: (body, account) => buildSwap(body, account),
};

export async function postSell(p: SellParams, body: unknown, deps: SellDeps = liveDeps): Promise<PostResult> {
  const account = body && typeof body === "object" ? (body as { account?: unknown }).account : undefined;
  if (typeof account !== "string" || !isAddress(account)) return { status: 400, body: { message: "Send a Solana wallet address as account." } };

  const read = await deps.balances(account);
  if (!read.ok) return { status: 503, body: { message: read.rateLimited ? "Solana's public server is busy. Try again in a minute." : "We couldn't read this wallet from Solana. Try again." } };
  const held = read.balances[p.ticker] ?? 0n;
  const sample = account === SAMPLE_WALLET && p.raw !== null;
  if (!sample && held === 0n) return { status: 422, body: { message: `This wallet holds no ${p.ticker}, so there's nothing to sell.` } };
  if (!sample && p.raw !== null && held < p.raw) return { status: 422, body: { message: `This wallet holds less ${p.ticker} than this sale needs.` } };
  const raw = p.raw ?? held;

  // Without a pressed minimum (another Actions client), Jupiter's default 50 bps. With one, tighten the slippage so the
  // transaction's own minimum lands at or just above it: re-quote at most twice if the price shifts between quotes.
  let bps = SLIPPAGE_BPS;
  let quoted: QuoteWithBody | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    quoted = await deps.quote(p.ticker, raw, bps);
    const o = quoted.outcome;
    if (o.kind !== "ok" || o.minOutUsdcRaw === null || p.min === null) break;
    const out = BigInt(o.outUsdcRaw);
    if (out < p.min) break; // the quote itself is below the promise: 409 below
    const target = slippageFor(out, p.min);
    if (target === bps && BigInt(o.minOutUsdcRaw) >= p.min) break;
    bps = target;
  }
  const { outcome, body: quoteBody } = quoted as QuoteWithBody;
  if (outcome.kind === "cant_sell") return { status: 422, body: { message: outcome.reason } };
  if (outcome.kind === "unavailable") return { status: 503, body: { message: "Jupiter didn't answer. Try again in a minute." } };
  if (outcome.minOutUsdcRaw === null) return { status: 503, body: { message: "Jupiter's quote came without a minimum, so we won't build it. Try again." } };
  const freshMin = BigInt(outcome.minOutUsdcRaw);
  if (p.min !== null && freshMin < p.min) {
    // What the button can honestly promise now: the fresh quote less the default 50 bps.
    const best = minOutFor(BigInt(outcome.outUsdcRaw), SLIPPAGE_BPS);
    return {
      status: 409,
      body: {
        message: `The price moved. The least this sale can pay is now ${usdFloor(Number(best) / 10 ** USDC_DECIMALS)}.`,
        minOutUsdcRaw: String(best),
        outUsdcRaw: outcome.outUsdcRaw,
        quotedAt: outcome.quotedAt,
      },
    };
  }

  const swap = await deps.swap(quoteBody, account);
  if (!swap.ok) return { status: 503, body: { message: "Jupiter couldn't build the transaction right now. Try again in a minute." } };

  const shares = await deps.shares(p.ticker, raw);
  const what = shares === null ? p.ticker : `${tokenCount(shares)} ${p.ticker}`;
  const least = ` for at least ${usdFloor(Number(freshMin) / 10 ** USDC_DECIMALS)} in USDC`;
  return {
    status: 200,
    body: {
      type: "transaction",
      transaction: swap.transaction,
      message: `Sells ${what}${least} through Jupiter. Nothing happens unless you sign it.`,
      details: {
        ticker: p.ticker,
        account,
        sample,
        heldRaw: String(held),
        inAmountRaw: String(raw),
        minOutUsdcRaw: outcome.minOutUsdcRaw,
        slippageBps: bps,
        quotedAt: outcome.quotedAt,
        lastValidBlockHeight: swap.lastValidBlockHeight,
        simulationError: swap.simulationError,
        simulationSlot: swap.simulationSlot,
      },
    },
  };
}
