import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { MAX_ROUTE_POOLS, pickPool } from "../src/lib/answer.ts";
import { deepestPoolLine, missingPoolLine, routeNote } from "../src/lib/copy.ts";
import { lookupPools, type PoolLookup, poolsFromReply, POOL_TTL_MS, REFUSAL_TTL_MS, resetPoolCache } from "../src/lib/geckoterminal.ts";
import type { HttpResult } from "../src/lib/http.ts";

const CLMM = "CKwJZwm7oj3nu4653N1EpDrqXbXAYXoPFiPeEnLouF8y";
const MANIFEST = "42aVSC3B1Bzs3MsVeMo9132sbLFbSK8Lumyxp4HCaiXp";
const NOT_LISTED = "11111111111111111111111111111111";

// GeckoTerminal's multi-pool reply for those three addresses, Sun Dec 6 2026 (trimmed): the unlisted one is
// left out, and Manifest's reserve is null.
const MULTI_OK: HttpResult = {
  status: 200,
  json: {
    data: [
      { id: `solana_${CLMM}`, attributes: { address: CLMM, name: "AAPLx / USDC", reserve_in_usd: "303663.119" }, relationships: { dex: { data: { id: "raydium-clmm" } } } },
      { id: `solana_${MANIFEST}`, attributes: { address: MANIFEST, name: "AAPLx / USDC", reserve_in_usd: null }, relationships: { dex: { data: { id: "manifest" } } } },
    ],
  },
  text: "",
  error: null,
  at: "2026-12-06T08:00:00.000Z",
};
const TOO_MANY: HttpResult = { status: 429, json: { status: "429", error: "Too Many Requests" }, text: "", error: null, at: "" };
const TIMEOUT: HttpResult = { status: null, json: null, text: "", error: "timed out after 6s", at: "" };

beforeEach(() => resetPoolCache());

function counting(reply: HttpResult) {
  const urls: string[] = [];
  return { urls, fetcher: async (url: string) => (urls.push(url), reply) };
}

test("a multi-pool reply: a reserve, a null reserve, and a pool it leaves out", () => {
  const m = poolsFromReply([CLMM, MANIFEST, NOT_LISTED], MULTI_OK);
  assert.deepEqual(m.get(CLMM), { status: "ok", pool: { address: CLMM, name: "AAPLx / USDC", dex: "raydium-clmm", reserveUsd: 303663.119, checkedAt: "2026-12-06T08:00:00.000Z" } });
  assert.equal(m.get(MANIFEST)?.status, "ok");
  assert.equal((m.get(MANIFEST) as Extract<PoolLookup, { status: "ok" }>).pool.reserveUsd, null);
  assert.deepEqual(m.get(NOT_LISTED), { status: "unlisted" });
});

test("a 429 or a timeout is a failed call, never an answer", () => {
  for (const reply of [TOO_MANY, TIMEOUT]) {
    for (const r of poolsFromReply([CLMM, MANIFEST], reply).values()) assert.equal(r.status, "failed");
  }
});

test("one call for all of an answer's pools, then a minute from memory", async () => {
  const { urls, fetcher } = counting(MULTI_OK);
  const t = 1_000_000;
  await lookupPools([CLMM, MANIFEST, NOT_LISTED], fetcher, t);
  assert.deepEqual(urls, [`https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/${CLMM},${MANIFEST},${NOT_LISTED}`]);
  await lookupPools([MANIFEST, CLMM], fetcher, t + POOL_TTL_MS - 1);
  assert.equal(urls.length, 1);
  // Only the pools not remembered go into the next call.
  await lookupPools([CLMM, "So11111111111111111111111111111111111111112"], fetcher, t + 1000);
  assert.equal(urls.length, 2);
  assert.ok(urls[1].endsWith("/multi/So11111111111111111111111111111111111111112"));
  await lookupPools([CLMM], fetcher, t + POOL_TTL_MS);
  assert.equal(urls.length, 3);
});

test("a burst shares the call in flight", async () => {
  const { urls, fetcher } = counting(MULTI_OK);
  await Promise.all([lookupPools([CLMM, MANIFEST], fetcher, 0), lookupPools([CLMM, MANIFEST], fetcher, 1), lookupPools([MANIFEST], fetcher, 2)]);
  assert.equal(urls.length, 1);
});

test("after a 429, nothing is asked for 30 seconds, even for other pools", async () => {
  const refused = counting(TOO_MANY);
  const t = 5_000_000;
  const first = await lookupPools([CLMM, MANIFEST], refused.fetcher, t);
  assert.equal(first.get(CLMM)?.status, "failed");
  await lookupPools([CLMM], refused.fetcher, t + 1000);
  await lookupPools([NOT_LISTED], refused.fetcher, t + 1000);
  assert.equal(refused.urls.length, 1);
  const ok = counting(MULTI_OK);
  const later = await lookupPools([CLMM], ok.fetcher, t + REFUSAL_TTL_MS);
  assert.equal(ok.urls.length, 1);
  assert.equal(later.get(CLMM)?.status, "ok");
});

test("a timeout is remembered for 30 seconds, not a minute", async () => {
  const slow = counting(TIMEOUT);
  await lookupPools([CLMM], slow.fetcher, 0);
  await lookupPools([CLMM], slow.fetcher, REFUSAL_TTL_MS - 1);
  assert.equal(slow.urls.length, 1);
  await lookupPools([CLMM], slow.fetcher, REFUSAL_TTL_MS);
  assert.equal(slow.urls.length, 2);
});

test("at most two route pools per answer", () => {
  assert.equal(MAX_ROUTE_POOLS, 2);
});

const ok = (address: string, reserveUsd: number | null): PoolLookup => ({ status: "ok", pool: { address, name: "AAPLx / USDC", dex: "raydium-clmm", reserveUsd, checkedAt: "2026-12-06T07:22:40.000Z" } });
const failed: PoolLookup = { status: "failed", detail: "HTTP 429" };
const DEEP = "DeepPoo1111111111111111111111111111111111111";
const labels = new Map([[CLMM, "Raydium CLMM"], [MANIFEST, "Manifest"]]);

test("a route pool with a reserve is named by Jupiter's label", () => {
  const pool = pickPool([MANIFEST, CLMM], labels, DEEP, new Map([[MANIFEST, ok(MANIFEST, null)], [CLMM, ok(CLMM, 303663)], [DEEP, ok(DEEP, 2e6)]]));
  assert.equal(pool.which, "route");
  assert.equal(pool.which === "route" && pool.label, "Raydium CLMM");
});

test("'doesn't say' only when GeckoTerminal answered; a failed call says it failed; one pool is singular", () => {
  const answered = pickPool([MANIFEST], labels, DEEP, new Map([[MANIFEST, ok(MANIFEST, null)], [DEEP, ok(DEEP, 2e6)]]));
  assert.deepEqual(answered.which === "deepest" && answered.look, { pools: 1, failed: false });
  assert.equal(routeNote({ pools: 1, failed: false }), "GeckoTerminal doesn't say how much the pool on this route holds.");

  const unlisted = pickPool([MANIFEST, NOT_LISTED], labels, DEEP, new Map<string, PoolLookup>([[MANIFEST, ok(MANIFEST, null)], [NOT_LISTED, { status: "unlisted" }], [DEEP, ok(DEEP, 2e6)]]));
  assert.deepEqual(unlisted.which === "deepest" && unlisted.look, { pools: 2, failed: false });
  assert.equal(routeNote({ pools: 2, failed: false }), "GeckoTerminal doesn't say how much the pools on this route hold.");

  const refused = pickPool([MANIFEST, CLMM], labels, DEEP, new Map([[MANIFEST, failed], [CLMM, failed], [DEEP, ok(DEEP, 2e6)]]));
  assert.deepEqual(refused.which === "deepest" && refused.look, { pools: 2, failed: true });
  assert.equal(routeNote({ pools: 2, failed: true }), "GeckoTerminal didn't answer when we asked how much the pools on this route hold.");
  assert.equal(routeNote({ pools: 1, failed: true }), "GeckoTerminal didn't answer when we asked how much the pool on this route holds.");
  assert.equal(routeNote({ pools: 0, failed: false }), "");
});

test("when the whole call failed, one sentence says so", () => {
  const all = pickPool([MANIFEST, CLMM], labels, DEEP, new Map([[MANIFEST, failed], [CLMM, failed], [DEEP, failed]]));
  assert.deepEqual(all, { which: "missing", detail: "GeckoTerminal didn't answer when we asked how much the pools hold." });
  const onlyDeep = pickPool([], labels, DEEP, new Map([[DEEP, failed]]));
  assert.deepEqual(onlyDeep, { which: "missing", detail: "GeckoTerminal didn't answer when we asked how much the pool holds." });
  // Friday's pool is also the route's only pool: still one pool.
  assert.deepEqual(pickPool([DEEP], labels, DEEP, new Map([[DEEP, failed]])), { which: "missing", detail: "GeckoTerminal didn't answer when we asked how much the pool holds." });
});

test("the rarer missing cases each say what happened", () => {
  assert.equal(missingPoolLine({ pools: 1, failed: false }, "failed", 2), "GeckoTerminal doesn't say how much the pool on this route holds. It didn't answer when we asked about the deepest pool.");
  assert.equal(missingPoolLine({ pools: 0, failed: false }, "unlisted", 1), "GeckoTerminal doesn't list the deepest pool we have on record.");
  assert.equal(missingPoolLine({ pools: 0, failed: false }, "none", 0), "We have no pool on record for this stock.");
  assert.equal(missingPoolLine({ pools: 2, failed: true }, "none", 2), "GeckoTerminal didn't answer when we asked how much the pools on this route hold. We have no pool on record for this stock.");
});

test("the deepest-pool sentence: a failed route call gives the remembered answer's time, never a fresh claim", () => {
  const at = "2026-12-06T07:22:40.000Z"; // 11:22 PM PT Saturday
  assert.deepEqual(deepestPoolLine({ pools: 0, failed: false }, at, "$2.03M"), ["GeckoTerminal says the deepest", "holds $2.03M."]);
  assert.deepEqual(deepestPoolLine({ pools: 1, failed: false }, at, "$2.03M"), ["GeckoTerminal doesn't say how much the pool on this route holds. It says the deepest", "holds $2.03M."]);
  assert.deepEqual(deepestPoolLine({ pools: 1, failed: true }, at, "$2.03M"), [
    "GeckoTerminal didn't answer when we asked how much the pool on this route holds. Its last answer, from 11:22 PM PT, says the deepest",
    "holds $2.03M.",
  ]);
  assert.deepEqual(deepestPoolLine({ pools: 2, failed: true }, at, null), [
    "GeckoTerminal didn't answer when we asked how much the pools on this route hold. Its last answer, from 11:22 PM PT, doesn't say how much the deepest",
    "holds.",
  ]);
  assert.equal(deepestPoolLine({ pools: 1, failed: true }, "", "$2.03M")[0], "GeckoTerminal didn't answer when we asked how much the pool on this route holds. Its last answer says the deepest");
});

test("a remembered pool keeps the time of the call that fetched it", async () => {
  const first = { ...MULTI_OK, at: "2026-12-06T07:22:40.000Z" };
  await lookupPools([CLMM], async () => first, 0);
  const again = await lookupPools([CLMM], async () => ({ ...MULTI_OK, at: "2026-12-06T07:23:20.000Z" }), POOL_TTL_MS - 1);
  const hit = again.get(CLMM);
  assert.equal(hit?.status === "ok" && hit.pool.checkedAt, "2026-12-06T07:22:40.000Z");
});
