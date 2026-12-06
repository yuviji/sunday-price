// GeckoTerminal (CoinGecko's on-chain API): the pool a sale goes into and how much money it holds.
import { GT } from "./constants.ts";
import { cached, dig, getJson, num } from "./http.ts";

export type PoolInfo = { address: string; name: string; dex: string; reserveUsd: number | null };
export type PoolResult = { ok: true; pool: PoolInfo } | { ok: false; status: number | null; detail: string };

export async function fetchPool(address: string): Promise<PoolResult> {
  const reply = await getJson(`${GT}/pools/${address}`);
  const attrs = dig(reply.json, "data", "attributes");
  if (reply.status !== 200 || !attrs) return { ok: false, status: reply.status, detail: reply.error ?? `HTTP ${reply.status}` };
  return {
    ok: true,
    pool: {
      address,
      name: String(dig(attrs, "name") ?? ""),
      dex: String(dig(reply.json, "data", "relationships", "dex", "data", "id") ?? ""),
      reserveUsd: num(dig(attrs, "reserve_in_usd")),
    },
  };
}

/** A 404 (GeckoTerminal does not list that pool) is cached; an outage is not. */
export function cachedPool(address: string): Promise<PoolResult> {
  return cached(`gt-pool:${address}`, () => fetchPool(address), (r) => r.ok || r.status === 404, 60_000);
}
