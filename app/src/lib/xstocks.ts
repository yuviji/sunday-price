// Every xStock on Solana (CoinGecko's xStocks category, mints from src/data/xstocks.v1.json), and for one of them:
// what a sale pays at several sizes (Jupiter) and the pools behind its price (GeckoTerminal).
// Keyless public APIs, so every reply is remembered briefly (only good replies), and a failure is shown as one.
import xstocksFile from "../data/xstocks.v1.json" with { type: "json" };
import { coingeckoRequest } from "./coingecko.ts";
import { GT, JUP_HOSTS } from "./constants.ts";
import { cached, dig, getJson, num } from "./http.ts";
import { sellQuote, type QuoteOutcome } from "./jupiter.ts";

export type XToken = { id: string; symbol: string; name: string; mint: string };
export const XSTOCKS: XToken[] = (xstocksFile as { tokens: XToken[] }).tokens;
export const XSTOCKS_FETCHED_AT: string = (xstocksFile as { fetchedAt: string }).fetchedAt;

export function findXStock(symbol: string): XToken | null {
  const s = symbol.toLowerCase();
  return XSTOCKS.find((t) => t.symbol.toLowerCase() === s) ?? null;
}

/** "Apple xStock" → "Apple". */
export function plainName(name: string): string {
  return name.replace(/\s*xStock$/i, "").trim();
}

// ---- the board ----

export type BoardRow = XToken & {
  image: string | null;
  /** CoinGecko current_price, USD per share. */
  priceUsd: number | null;
  change24hPct: number | null;
  /** GeckoTerminal: all the token's Solana pools together. */
  liquidityUsd: number | null;
  onchainVolume24hUsd: number | null;
};

export type Board = { ok: true; rows: BoardRow[]; marketsAt: string; onchainAt: string | null; onchainMissing: number } | { ok: false; detail: string };

const GT_BATCH = 30;

export async function fetchBoard(): Promise<Board> {
  const { url, headers } = coingeckoRequest("/coins/markets?vs_currency=usd&category=xstocks-ecosystem&per_page=250&precision=full");
  const markets = await getJson(url, headers);
  if (markets.status !== 200 || !Array.isArray(markets.json)) return { ok: false, detail: `CoinGecko: ${markets.error ?? `HTTP ${markets.status}`}` };
  const byId = new Map((markets.json as unknown[]).map((r) => [String(dig(r, "id")), r]));

  const onchain = new Map<string, { liq: number | null; vol: number | null }>();
  let onchainAt: string | null = null;
  const batches: string[][] = [];
  for (let i = 0; i < XSTOCKS.length; i += GT_BATCH) batches.push(XSTOCKS.slice(i, i + GT_BATCH).map((t) => t.mint));
  const replies = await Promise.all(batches.map((mints) => getJson(`${GT}/tokens/multi/${mints.join(",")}`)));
  for (const reply of replies) {
    const rows = dig(reply.json, "data");
    if (reply.status !== 200 || !Array.isArray(rows)) {
      console.warn(`[board] GeckoTerminal tokens/multi: ${reply.error ?? `HTTP ${reply.status}`}`);
      continue;
    }
    onchainAt = reply.at;
    for (const row of rows) {
      onchain.set(String(dig(row, "attributes", "address")), {
        liq: num(dig(row, "attributes", "total_reserve_in_usd")),
        vol: num(dig(row, "attributes", "volume_usd", "h24")),
      });
    }
  }

  const rows: BoardRow[] = XSTOCKS.map((t) => {
    const m = byId.get(t.id);
    const o = onchain.get(t.mint);
    const image = m ? dig(m, "image") : null;
    return {
      ...t,
      image: typeof image === "string" ? image : null,
      priceUsd: m ? num(dig(m, "current_price")) : null,
      change24hPct: m ? num(dig(m, "price_change_percentage_24h")) : null,
      liquidityUsd: o?.liq ?? null,
      onchainVolume24hUsd: o?.vol ?? null,
    };
  });
  rows.sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1) || a.symbol.localeCompare(b.symbol));
  return { ok: true, rows, marketsAt: markets.at, onchainAt, onchainMissing: rows.filter((r) => r.liquidityUsd === null).length };
}

export function cachedBoard(): Promise<Board> {
  return cached("board", fetchBoard, (b) => b.ok, 120_000);
}

// ---- one stock: sale sizes and pools ----

export const SALE_SIZES = [100, 1_000, 10_000, 50_000, 100_000] as const;

export type SaleStep = {
  /** Dollars' worth of tokens at the $100 sale's rate. */
  size: number;
  rawIn: bigint;
  quote: QuoteOutcome;
  /** quote out / size − 1, in percent. Null without a quote. */
  vsSmallPct: number | null;
};

export type Depth =
  | { ok: true; steps: SaleStep[]; quotedAt: string }
  /** Could not get a starting price or the $100 quote. */
  | { ok: false; thin?: false; detail: string; cantSell: boolean }
  /** Jupiter's own price says $100, but selling those tokens pays far less: there is no real market to chart. */
  | { ok: false; thin: true; priceUsd: number; paysFor100: number; quotedAt: string };

/** Jupiter's price per token, only to size the first $100 sale. Every figure shown is a sale quote. */
async function startPrice(mint: string): Promise<number | null> {
  for (const host of JUP_HOSTS) {
    const reply = await getJson(`${host}/price/v3?ids=${mint}`);
    const p = num(dig(reply.json, mint, "usdPrice"));
    if (reply.status === 200 && p && p > 0) return p;
  }
  const gt = await getJson(`${GT}/tokens/${mint}`);
  const p = num(dig(gt.json, "data", "attributes", "price_usd"));
  return p && p > 0 ? p : null;
}

export async function fetchDepth(token: XToken, decimals = 8): Promise<Depth> {
  const price = await startPrice(token.mint);
  if (!price) return { ok: false, detail: "No price to size a sale from: Jupiter and GeckoTerminal did not answer.", cantSell: false };
  const raw100 = BigInt(Math.max(1, Math.floor((100 / price) * 10 ** decimals)));
  const first = await sellQuote(token.mint, raw100, token.symbol);
  if (first.kind !== "ok") return { ok: false, detail: first.kind === "cant_sell" ? first.reason : "Jupiter did not answer.", cantSell: first.kind === "cant_sell" };
  if (first.outUsdc < 50) return { ok: false, thin: true, priceUsd: price, paysFor100: first.outUsdc, quotedAt: first.quotedAt };
  // The $100 sale's rate, USD per raw token. Bigger sizes are the same tokens-per-dollar, so the drop is the sale itself.
  const rate = first.outUsdc / Number(raw100);
  const steps: SaleStep[] = [{ size: 100, rawIn: raw100, quote: first, vsSmallPct: 0 }];
  for (const size of SALE_SIZES.slice(1)) {
    const rawIn = BigInt(Math.floor(size / rate));
    const quote = await sellQuote(token.mint, rawIn, token.symbol);
    steps.push({ size, rawIn, quote, vsSmallPct: quote.kind === "ok" ? (quote.outUsdc / size - 1) * 100 : null });
  }
  return { ok: true, steps, quotedAt: first.quotedAt };
}

export function cachedDepth(token: XToken): Promise<Depth> {
  return cached(`depth:${token.mint}`, () => fetchDepth(token), (d) => d.ok && d.steps.every((s) => s.quote.kind !== "unavailable"), 60_000);
}

export type Pool = { address: string; name: string; dex: string; reserveUsd: number | null; volume24hUsd: number | null; sells24h: number | null; buys24h: number | null };
export type Pools = { ok: true; pools: Pool[]; at: string } | { ok: false; detail: string };

export async function fetchPools(mint: string): Promise<Pools> {
  const reply = await getJson(`${GT}/tokens/${mint}/pools?page=1`);
  const rows = dig(reply.json, "data");
  if (reply.status !== 200 || !Array.isArray(rows)) return { ok: false, detail: `GeckoTerminal: ${reply.error ?? `HTTP ${reply.status}`}` };
  const pools = rows.map((r) => ({
    address: String(dig(r, "attributes", "address") ?? ""),
    name: String(dig(r, "attributes", "name") ?? ""),
    dex: String(dig(r, "relationships", "dex", "data", "id") ?? ""),
    reserveUsd: num(dig(r, "attributes", "reserve_in_usd")),
    volume24hUsd: num(dig(r, "attributes", "volume_usd", "h24")),
    sells24h: num(dig(r, "attributes", "transactions", "h24", "sells")),
    buys24h: num(dig(r, "attributes", "transactions", "h24", "buys")),
  }));
  pools.sort((a, b) => (b.reserveUsd ?? -1) - (a.reserveUsd ?? -1));
  return { ok: true, pools, at: reply.at };
}

export function cachedPools(mint: string): Promise<Pools> {
  return cached(`pools:${mint}`, () => fetchPools(mint), (p) => p.ok, 120_000);
}

/** GeckoTerminal's dex ids, as people say them: "raydium-clmm" → "Raydium CLMM". */
export function dexName(id: string): string {
  const known: Record<string, string> = { "raydium-clmm": "Raydium CLMM", raydium: "Raydium", "orca": "Orca", "meteora": "Meteora", "meteora-dlmm": "Meteora DLMM", "meteora-damm-v2": "Meteora DAMM v2", "pancakeswap-v3-solana": "PancakeSwap v3", "pumpswap": "PumpSwap" };
  return known[id] ?? id.split("-").map((w) => (w.length <= 4 && /\d|v\d/.test(w) ? w : w[0]?.toUpperCase() + w.slice(1))).join(" ");
}
