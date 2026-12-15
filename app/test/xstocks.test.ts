import assert from "node:assert/strict";
import { test } from "node:test";
import { TICKERS, TOKENS } from "../src/lib/constants.ts";
import { dexName, findXStock, plainName, XSTOCKS } from "../src/lib/xstocks.ts";

test("the xStocks list has unique symbols and mints, and agrees with the six names' mints", () => {
  assert.ok(XSTOCKS.length >= 100);
  assert.equal(new Set(XSTOCKS.map((t) => t.symbol)).size, XSTOCKS.length);
  assert.equal(new Set(XSTOCKS.map((t) => t.mint)).size, XSTOCKS.length);
  for (const t of TICKERS) assert.equal(findXStock(t)?.mint, TOKENS[t].mint);
});

test("lookup is case-insensitive; names and dexes read plainly", () => {
  assert.equal(findXStock("aaplx")?.symbol, "AAPLx");
  assert.equal(findXStock("nope"), null);
  assert.equal(plainName("Apple xStock"), "Apple");
  assert.equal(dexName("raydium-clmm"), "Raydium CLMM");
  assert.equal(dexName("byreal"), "Byreal");
});

test("fetchPools sorts by money in the pool and reports a failed call as failed", async () => {
  const { fetchPools } = await import("../src/lib/xstocks.ts");
  const real = globalThis.fetch;
  const body = { data: [
    { attributes: { address: "a", name: "A / USDC", reserve_in_usd: "10", volume_usd: { h24: "5" }, transactions: { h24: { sells: 1, buys: 2 } } }, relationships: { dex: { data: { id: "orca" } } } },
    { attributes: { address: "b", name: "B / USDC", reserve_in_usd: "99", volume_usd: { h24: "1" }, transactions: { h24: { sells: 3, buys: 4 } } }, relationships: { dex: { data: { id: "raydium" } } } },
  ] };
  globalThis.fetch = (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
  try {
    const ok = await fetchPools("mint1");
    assert.ok(ok.ok);
    assert.deepEqual(ok.pools.map((p) => p.address), ["b", "a"]);
    globalThis.fetch = (async () => new Response("{}", { status: 429 })) as typeof fetch;
    const bad = await fetchPools("mint2");
    assert.equal(bad.ok, false);
  } finally {
    globalThis.fetch = real;
  }
});
