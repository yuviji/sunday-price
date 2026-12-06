// GeckoTerminal (CoinGecko's on-chain API): the pools a sale goes into and how much money they hold.
// The public API allows about 30 calls a minute, and a visitor clicking through the six names can make a
// dozen page loads in two minutes. So every answer asks for all its pools in one multi-pool call, each pool
// is remembered for a minute, and a refusal is remembered for 30 seconds instead of being asked again.
import { GT } from "./constants.ts";
import { dig, getJson, type HttpResult, num } from "./http.ts";

/** checkedAt: when GeckoTerminal's reply arrived. A pool remembered from an earlier call keeps that call's time. */
export type PoolInfo = { address: string; name: string; dex: string; reserveUsd: number | null; checkedAt: string };

export type PoolLookup =
  | { status: "ok"; pool: PoolInfo }
  /** GeckoTerminal answered and does not list this pool. */
  | { status: "unlisted" }
  /** The call failed (429, timeout, outage). detail is for the server log. */
  | { status: "failed"; detail: string };

export type PoolFetcher = (url: string) => Promise<HttpResult>;

export const POOL_TTL_MS = 60_000;
export const REFUSAL_TTL_MS = 30_000;

export function poolsFromReply(addresses: string[], reply: HttpResult): Map<string, PoolLookup> {
  const out = new Map<string, PoolLookup>();
  const rows = dig(reply.json, "data");
  if (reply.status !== 200 || !Array.isArray(rows)) {
    const detail = reply.error ?? `HTTP ${reply.status}`;
    for (const a of addresses) out.set(a, { status: "failed", detail });
    return out;
  }
  for (const row of rows) {
    const address = String(dig(row, "attributes", "address") ?? "");
    if (!addresses.includes(address)) continue;
    out.set(address, {
      status: "ok",
      pool: {
        address,
        name: String(dig(row, "attributes", "name") ?? ""),
        dex: String(dig(row, "relationships", "dex", "data", "id") ?? ""),
        reserveUsd: num(dig(row, "attributes", "reserve_in_usd")),
        checkedAt: reply.at,
      },
    });
  }
  for (const a of addresses) if (!out.has(a)) out.set(a, { status: "unlisted" });
  return out;
}

type Entry = { at: number; value: Promise<PoolLookup>; ttl: number };
const store = new Map<string, Entry>();
/** After a 429, no new calls until this time: every pool not already remembered reads as failed. */
let coolUntil = 0;

/** For tests. */
export function resetPoolCache(): void {
  store.clear();
  coolUntil = 0;
}

/** Each address's pool, from memory where fresh, otherwise from one multi-pool call for all the rest (callers pass a few). */
export function lookupPools(addresses: string[], fetcher: PoolFetcher = (url) => getJson(url), now = Date.now()): Promise<Map<string, PoolLookup>> {
  const wanted = [...new Set(addresses)].filter(Boolean);
  const missing: string[] = [];
  for (const a of wanted) {
    const hit = store.get(a);
    if (hit && now - hit.at < hit.ttl) continue;
    missing.push(a);
  }
  const cooling = now < coolUntil;
  if (missing.length && !cooling) {
    const batch = fetcher(`${GT}/pools/multi/${missing.join(",")}`)
      .catch((err): HttpResult => ({ status: null, json: null, text: "", error: String(err), at: new Date().toISOString() }))
      .then((reply) => {
        if (reply.status === 429) coolUntil = now + REFUSAL_TTL_MS;
        if (reply.status !== 200) console.warn(`[geckoterminal] ${missing.length} pool(s): ${reply.error ?? `HTTP ${reply.status}`}`);
        return poolsFromReply(missing, reply);
      });
    for (const a of missing) {
      // In flight: fresh until it settles, then kept for a minute, or 30 seconds if the call failed.
      const entry: Entry = { at: now, ttl: Number.POSITIVE_INFINITY, value: batch.then((m) => m.get(a) ?? { status: "unlisted" }) };
      entry.value.then((r) => {
        entry.ttl = r.status === "failed" ? REFUSAL_TTL_MS : POOL_TTL_MS;
      });
      store.set(a, entry);
    }
  }
  if (store.size > 500) for (const [k, e] of store) if (now - e.at >= e.ttl) store.delete(k);
  const refused: PoolLookup = { status: "failed", detail: "not asked: cooling down after HTTP 429" };
  return Promise.all(wanted.map(async (a) => [a, cooling && missing.includes(a) ? refused : await (store.get(a) as Entry).value] as const)).then((pairs) => new Map(pairs));
}
