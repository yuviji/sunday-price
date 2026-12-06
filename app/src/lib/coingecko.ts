// CoinGecko: name, image and price per share for the six xStocks, in one /coins/markets call.
// Works keyless on the public API. COINGECKO_API_KEY switches to a keyed plan: pro (as capture.py,
// pro-api host + x-cg-pro-api-key) unless COINGECKO_API_PLAN=demo (public host + x-cg-demo-api-key).
import { CG, CG_PRO, TICKERS, TOKENS, type Ticker } from "./constants.ts";
import { cached, dig, getJson, num } from "./http.ts";

export type CoinInfo = { id: string; name: string; image: string | null; priceUsd: number | null; lastUpdated: string | null };
export type Markets = { ok: true; coins: Partial<Record<Ticker, CoinInfo>> } | { ok: false; detail: string };

export function coingeckoRequest(path: string, env: Record<string, string | undefined> = process.env): { url: string; headers: Record<string, string> } {
  const key = env.COINGECKO_API_KEY?.trim();
  if (!key) return { url: `${CG}${path}`, headers: {} };
  if (env.COINGECKO_API_PLAN?.trim().toLowerCase() === "demo") return { url: `${CG}${path}`, headers: { "x-cg-demo-api-key": key } };
  return { url: `${CG_PRO}${path}`, headers: { "x-cg-pro-api-key": key } };
}

export async function fetchMarkets(): Promise<Markets> {
  const ids = TICKERS.map((t) => TOKENS[t].cgId).join(",");
  const { url, headers } = coingeckoRequest(`/coins/markets?vs_currency=usd&ids=${ids}&precision=full`);
  const reply = await getJson(url, headers);
  if (reply.status !== 200 || !Array.isArray(reply.json)) {
    return { ok: false, detail: reply.error ?? `HTTP ${reply.status}` };
  }
  const coins: Partial<Record<Ticker, CoinInfo>> = {};
  for (const ticker of TICKERS) {
    const row = (reply.json as unknown[]).find((r) => dig(r, "id") === TOKENS[ticker].cgId);
    if (!row) continue;
    coins[ticker] = {
      id: TOKENS[ticker].cgId,
      name: String(dig(row, "name") ?? ticker),
      image: typeof dig(row, "image") === "string" ? (dig(row, "image") as string) : null,
      priceUsd: num(dig(row, "current_price")),
      lastUpdated: typeof dig(row, "last_updated") === "string" ? (dig(row, "last_updated") as string) : null,
    };
  }
  return { ok: true, coins };
}

export function cachedMarkets(): Promise<Markets> {
  return cached("cg-markets", fetchMarkets, (m) => m.ok, 20_000);
}
