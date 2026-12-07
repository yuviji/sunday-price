// The Solana Action behind "Sell for at least $Y (or not at all)" (Solana Actions spec v2.4): GET describes the
// sale, POST {account} returns Jupiter's real unsigned mainnet transaction for that wallet. We never sign or send it.
import { isAddress } from "./base58.ts";
import { buttonLabel } from "./copy.ts";
import { isTicker, TOKENS, type Ticker } from "./constants.ts";
import { tokenCount, usdFloor } from "./format.ts";
import { buildSwap, type QuoteWithBody, sellQuoteWithBody, type Swap } from "./jupiter.ts";
import { cachedMints, readXstockBalances, sharesForRaw, type WalletRead } from "./solana.ts";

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

export type SellParams = { ticker: Ticker; raw: bigint | null };

/** ?ticker=NVDAx[&raw=<base units>]. Without raw the sale is the wallet's whole balance. */
export function parseSellParams(q: URLSearchParams): { ok: true; params: SellParams } | { ok: false; message: string } {
  const ticker = q.get("ticker") ?? "";
  if (!isTicker(ticker)) return { ok: false, message: "Unknown stock token." };
  const rawText = q.get("raw");
  if (rawText === null || rawText === "") return { ok: true, params: { ticker, raw: null } };
  if (!/^\d{1,20}$/.test(rawText) || BigInt(rawText) === 0n) return { ok: false, message: "The amount to sell must be a whole number of base units above zero." };
  return { ok: true, params: { ticker, raw: BigInt(rawText) } };
}

export function sellHref(p: SellParams): string {
  return `/api/actions/sell?ticker=${p.ticker}${p.raw === null ? "" : `&raw=${p.raw}`}`;
}

export type ActionGet = {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  links: { actions: { type: "transaction"; label: string; href: string }[] };
};

export function actionGet(p: SellParams, iconUrl: string, minOutUsdc: number | null): ActionGet {
  const label = minOutUsdc === null ? (p.raw === null ? `Sell all my ${p.ticker}` : `Sell ${p.ticker}`) : buttonLabel(minOutUsdc);
  return {
    type: "action",
    icon: iconUrl,
    title: `Sell ${p.ticker} for USDC`,
    description: "Jupiter's live quote for your tokens. The least you'd get is on the button; the chain won't sell for less. Not for US persons.",
    label,
    links: { actions: [{ type: "transaction", label, href: sellHref(p) }] },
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
    inAmountRaw: string;
    minOutUsdcRaw: string | null;
    quotedAt: string;
    lastValidBlockHeight: number | null;
    simulationError: string | null;
    simulationSlot: number | null;
  };
};

export type PostResult = { status: 200; body: ActionPost } | { status: 400 | 422 | 503; body: { message: string } };

export type SellDeps = {
  balances: (account: string) => Promise<WalletRead>;
  shares: (ticker: Ticker, raw: bigint) => Promise<number | null>;
  quote: (ticker: Ticker, raw: bigint) => Promise<QuoteWithBody>;
  swap: (quoteBody: unknown, account: string) => Promise<Swap>;
};

const liveDeps: SellDeps = {
  balances: readXstockBalances,
  shares: async (ticker, raw) => {
    const m = await cachedMints();
    return m.ok ? sharesForRaw(raw, m.mints[ticker].multiplier, m.mints[ticker].decimals) : null;
  },
  quote: (ticker, raw) => sellQuoteWithBody(TOKENS[ticker].mint, raw, ticker),
  swap: (body, account) => buildSwap(body, account),
};

export async function postSell(p: SellParams, body: unknown, deps: SellDeps = liveDeps): Promise<PostResult> {
  const account = body && typeof body === "object" ? (body as { account?: unknown }).account : undefined;
  if (typeof account !== "string" || !isAddress(account)) return { status: 400, body: { message: "Send a Solana wallet address as account." } };

  const read = await deps.balances(account);
  if (!read.ok) return { status: 503, body: { message: read.rateLimited ? "Solana's public server is busy. Try again in a minute." : "We couldn't read this wallet from Solana. Try again." } };
  const held = read.balances[p.ticker] ?? 0n;
  if (held === 0n) return { status: 422, body: { message: `This wallet holds no ${p.ticker}, so there's nothing to sell.` } };
  if (p.raw !== null && held < p.raw) return { status: 422, body: { message: `This wallet holds less ${p.ticker} than this sale needs.` } };
  const raw = p.raw ?? held;

  const { outcome, body: quoteBody } = await deps.quote(p.ticker, raw);
  if (outcome.kind === "cant_sell") return { status: 422, body: { message: outcome.reason } };
  if (outcome.kind === "unavailable") return { status: 503, body: { message: "Jupiter didn't answer. Try again in a minute." } };

  const swap = await deps.swap(quoteBody, account);
  if (!swap.ok) return { status: 503, body: { message: "Jupiter couldn't build the transaction right now. Try again in a minute." } };

  const shares = await deps.shares(p.ticker, raw);
  const what = shares === null ? p.ticker : `${tokenCount(shares)} ${p.ticker}`;
  const least = outcome.minOutUsdc === null ? "" : ` for at least ${usdFloor(outcome.minOutUsdc)} in USDC`;
  return {
    status: 200,
    body: {
      type: "transaction",
      transaction: swap.transaction,
      message: `Sells ${what}${least} through Jupiter. Nothing happens unless you sign it.`,
      details: {
        ticker: p.ticker,
        account,
        inAmountRaw: String(raw),
        minOutUsdcRaw: outcome.minOutUsdcRaw,
        quotedAt: outcome.quotedAt,
        lastValidBlockHeight: swap.lastValidBlockHeight,
        simulationError: swap.simulationError,
        simulationSlot: swap.simulationSlot,
      },
    },
  };
}
