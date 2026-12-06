// The xStock mint's scaledUiAmount multiplier in force now, as capture.py scaled_ui_amount.
// Only the Last-close-unavailable path needs it: with no Friday price, "$100 of NVDAx now" is sized
// from CoinGecko's price per share, then raw = floor(shares / multiplier * 10^decimals) (film.py raw_amount).
import { PUBLIC_RPC } from "./constants.ts";
import { cached, dig, getJson, num } from "./http.ts";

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

export async function fetchMint(mint: string): Promise<{ ok: true; info: MintInfo } | { ok: false; detail: string }> {
  const rpc = process.env.SOLANA_RPC_URL?.trim() || PUBLIC_RPC;
  const reply = await getJson(rpc, { "Content-Type": "application/json" }, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [mint, { encoding: "jsonParsed" }] }),
  });
  const info = dig(reply.json, "result", "value", "data", "parsed", "info") as MintInfo | undefined;
  if (!info || typeof info.decimals !== "number") return { ok: false, detail: reply.error ?? `RPC HTTP ${reply.status}` };
  return { ok: true, info };
}

export function cachedMint(mint: string) {
  return cached(`mint:${mint}`, () => fetchMint(mint), (r) => r.ok, 10 * 60_000);
}
