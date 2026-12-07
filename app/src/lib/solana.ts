// Solana reads over public JSON-RPC: each xStock mint's scaledUiAmount multiplier (as capture.py
// scaled_ui_amount) and a wallet's xStock balances. Raw units are what a wallet holds; shares are raw units
// times the multiplier in force now (what wallets display), so a multiplier change never alters the bag.
import { PUBLIC_RPC, TICKERS, TOKENS, type Ticker } from "./constants.ts";
import { cached, dig, getJson, num } from "./http.ts";

export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export type MintInfo = { decimals: number; extensions?: { extension: string; state?: Record<string, unknown> }[] };

export function multiplierNow(info: MintInfo, nowUnix = Math.floor(Date.now() / 1000)): number | null {
  const ext = Object.fromEntries((info.extensions ?? []).map((e) => [e.extension, e.state ?? {}]));
  const scaled = ext.scaledUiAmountConfig as Record<string, unknown> | undefined;
  if (scaled) {
    const at = num(scaled.newMultiplierEffectiveTimestamp);
    return num(at !== null && nowUnix >= at ? scaled.newMultiplier : scaled.multiplier);
  }
  return info.extensions?.length ? 1 : null; // extension list read and the config is verifiably absent
}

export function rawForShares(sharesUi: number, multiplier: number, decimals: number): bigint {
  return BigInt(Math.floor((sharesUi / multiplier) * 10 ** decimals));
}

/** Shares a wallet shows for `raw` base units: raw / 10^decimals × multiplier. */
export function sharesForRaw(raw: bigint, multiplier: number, decimals: number): number {
  return (Number(raw) / 10 ** decimals) * multiplier;
}

export function rpcUrl(): string {
  return process.env.SOLANA_RPC_URL?.trim() || PUBLIC_RPC;
}

export type RpcReply = { ok: true; result: unknown } | { ok: false; detail: string; rateLimited: boolean };

export async function rpc(method: string, params: unknown[]): Promise<RpcReply> {
  const reply = await getJson(rpcUrl(), { "Content-Type": "application/json" }, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const error = dig(reply.json, "error");
  const rateLimited = reply.status === 429 || dig(error, "code") === 429;
  if (reply.status !== 200 || error || !reply.json || typeof reply.json !== "object" || !("result" in reply.json)) {
    const detail = reply.error ?? `RPC ${method}: HTTP ${reply.status}${error ? ` ${String(dig(error, "message") ?? "")}` : ""}`;
    return { ok: false, detail, rateLimited };
  }
  return { ok: true, result: (reply.json as { result: unknown }).result };
}

export async function fetchMint(mint: string): Promise<{ ok: true; info: MintInfo } | { ok: false; detail: string }> {
  const reply = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const info = reply.ok ? (dig(reply.result, "value", "data", "parsed", "info") as MintInfo | undefined) : undefined;
  if (!info || typeof info.decimals !== "number") return { ok: false, detail: reply.ok ? "mint account not parsed" : reply.detail };
  return { ok: true, info };
}

export function cachedMint(mint: string) {
  return cached(`mint:${mint}`, () => fetchMint(mint), (r) => r.ok, 10 * 60_000);
}

export type MintNow = { decimals: number; multiplier: number };
export type Mints = { ok: true; mints: Record<Ticker, MintNow> } | { ok: false; detail: string };

/** All six mints in one getMultipleAccounts call, each with the multiplier in force now. */
export function parseMints(result: unknown, nowUnix = Math.floor(Date.now() / 1000)): Mints {
  const values = dig(result, "value");
  if (!Array.isArray(values) || values.length !== TICKERS.length) return { ok: false, detail: "RPC returned the wrong number of mints" };
  const mints = {} as Record<Ticker, MintNow>;
  for (const [i, ticker] of TICKERS.entries()) {
    const info = dig(values[i], "data", "parsed", "info") as MintInfo | undefined;
    const multiplier = info && typeof info.decimals === "number" ? multiplierNow(info, nowUnix) : null;
    if (!info || !multiplier) return { ok: false, detail: `no multiplier for ${ticker}` };
    mints[ticker] = { decimals: info.decimals, multiplier };
  }
  return { ok: true, mints };
}

export function cachedMints(): Promise<Mints> {
  return cached(
    "mints",
    async () => {
      const reply = await rpc("getMultipleAccounts", [TICKERS.map((t) => TOKENS[t].mint), { encoding: "jsonParsed" }]);
      return reply.ok ? parseMints(reply.result) : { ok: false, detail: reply.detail };
    },
    (m) => m.ok,
    10 * 60_000,
  );
}

/** Raw base units of each of the six xStocks a wallet holds, summed over its Token-2022 accounts. Zero balances are left out. */
export function parseBalances(result: unknown): Partial<Record<Ticker, bigint>> {
  const byMint = new Map(TICKERS.map((t) => [TOKENS[t].mint, t]));
  const out: Partial<Record<Ticker, bigint>> = {};
  const accounts = dig(result, "value");
  for (const account of Array.isArray(accounts) ? accounts : []) {
    const info = dig(account, "account", "data", "parsed", "info");
    const ticker = byMint.get(String(dig(info, "mint") ?? ""));
    const amount = dig(info, "tokenAmount", "amount");
    if (!ticker || typeof amount !== "string" || !/^\d+$/.test(amount)) continue;
    const raw = (out[ticker] ?? 0n) + BigInt(amount);
    if (raw > 0n) out[ticker] = raw;
  }
  return out;
}

export type WalletRead =
  | { ok: true; balances: Partial<Record<Ticker, bigint>> }
  | { ok: false; detail: string; rateLimited: boolean };

export async function readXstockBalances(owner: string): Promise<WalletRead> {
  const reply = await rpc("getTokenAccountsByOwner", [owner, { programId: TOKEN_2022 }, { encoding: "jsonParsed" }]);
  if (!reply.ok) return reply;
  return { ok: true, balances: parseBalances(reply.result) };
}

export function cachedBalances(owner: string): Promise<WalletRead> {
  return cached(`bal:${owner}`, () => readXstockBalances(owner), (r) => r.ok, 15_000);
}
