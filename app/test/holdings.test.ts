import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACTION_HEADERS, ACTIONS_JSON, actionGet, parseSellParams, postSell, type SellDeps, SOLANA_MAINNET } from "../src/lib/actions.ts";
import { base58Decode, base58Encode, isAddress } from "../src/lib/base58.ts";
import { TOKENS } from "../src/lib/constants.ts";
import { AVERAGE_LINE, buttonLabel } from "../src/lib/copy.ts";
import { fridayValue, marketValue, SAMPLE, SAMPLE_SIGNER, sampleRaw } from "../src/lib/holdings.ts";
import { classifyReply } from "../src/lib/jupiter.ts";
import { parseBalances, parseMints, sharesForRaw } from "../src/lib/solana.ts";
import { holdingsHref, parseSource } from "../src/lib/source.ts";
import { decodeTransaction, describeTransaction, JUPITER_V6, minOutFor, readJupiterSwap } from "../src/lib/tx.ts";

const FIX = JSON.parse(readFileSync(new URL("./fixtures/jupiter-swap-nvdax.json", import.meta.url), "utf8"));
const NVDAX = TOKENS.NVDAx.mint;

test("base58 round-trips a real address and rejects junk", () => {
  const bytes = base58Decode(SAMPLE_SIGNER);
  assert.equal(bytes?.length, 32);
  assert.equal(base58Encode(bytes as Uint8Array), SAMPLE_SIGNER);
  assert.ok(isAddress("11111111111111111111111111111111"));
  assert.ok(!isAddress("not-an-address"));
  assert.ok(!isAddress("0OIl0OIl0OIl0OIl0OIl0OIl0OIl0OIl"));
  assert.ok(!isAddress(`${SAMPLE_SIGNER}x`));
});

test("shares = raw / 10^8 × the multiplier, matching the RPC's own uiAmount (Dec 6 read)", () => {
  // getTokenAccountsByOwner for SAMPLE_SIGNER, NVDAx: amount 9711370582, uiAmount 97.38757565; NVDAx newMultiplier in force.
  assert.ok(Math.abs(sharesForRaw(9711370582n, 1.0028200945446666, 8) - 97.38757565) < 1e-8);
});

test("the multiplier in force is newMultiplier once its time has passed, the old one before", () => {
  const mint = (m: string, n: string, at: number) => ({ data: { parsed: { info: { decimals: 8, extensions: [{ extension: "scaledUiAmountConfig", state: { multiplier: m, newMultiplier: n, newMultiplierEffectiveTimestamp: at } }] } } } });
  const value = Array.from({ length: 6 }, () => mint("1.0017", "1.0028", 1_000));
  const before = parseMints({ value }, 999);
  const after = parseMints({ value }, 1_000);
  assert.ok(before.ok && after.ok);
  if (before.ok && after.ok) {
    assert.equal(before.mints.NVDAx.multiplier, 1.0017);
    assert.equal(after.mints.NVDAx.multiplier, 1.0028);
  }
  assert.equal(parseMints({ value: value.slice(1) }).ok, false);
});

test("the sample basket comes back as the shares it names", () => {
  for (const s of SAMPLE) {
    const raw = sampleRaw(s.shares, { decimals: 8, multiplier: 1.0028200945446666 });
    const back = sharesForRaw(raw, 1.0028200945446666, 8);
    assert.ok(back <= s.shares && s.shares - back < 1e-7, `${s.ticker} ${back}`);
  }
});

test("balances: only our six mints, summed across accounts, zero left out", () => {
  const acct = (mint: string, amount: string) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { amount } } } } } });
  const b = parseBalances({ value: [acct(NVDAX, "100"), acct(NVDAX, "23"), acct(TOKENS.SPYx.mint, "0"), acct("XsOtherMint111111111111111111111111111111", "5")] });
  assert.deepEqual(b, { NVDAx: 123n });
});

test("market price = shares × CoinGecko's per-share price; missing stays missing", () => {
  assert.equal(marketValue(2, 409.5), 819);
  assert.equal(marketValue(2, null), null);
});

test("Friday value: the same raw tokens at Friday's close per raw token; never a number without a passing candle", () => {
  const v = fridayValue("NVDAx", 100_000_000n);
  assert.ok(v.ok);
  const broken = { schema: "onchain-reference/v1", label: "Friday · 1:00 PM PT · on-chain price", bell_pt: "2026-12-04T13:00:00-08:00", tickers: { NVDAx: { pass: false, candle: null } } };
  const none = fridayValue("NVDAx", 100_000_000n, broken);
  assert.deepEqual(none, { ok: false, noTrade: true });
});

test("the button carries the swap's minimum (otherAmountThreshold), rounded down to the cent", () => {
  const body = { ...FIX.quote, priceImpactPct: "0", routePlan: [] };
  const q = classifyReply({ status: 200, json: body, text: "", error: null, at: "2026-12-07T05:23:00Z" }, "h", "NVDAx");
  assert.equal(q?.kind, "ok");
  if (q?.kind !== "ok") return;
  assert.equal(q.minOutUsdcRaw, "135775669");
  assert.equal(buttonLabel(q.minOutUsdc as number), "Sell for at least $135.77 (or not at all)");
  assert.equal(buttonLabel(677.999999), "Sell for at least $677.99 (or not at all)");
  assert.equal(buttonLabel(677.4), "Sell for at least $677.40 (or not at all)");
});

test("the recorded Jupiter transaction decodes: unsigned, the holder signs, Jupiter's route with the minimum", () => {
  const msg = decodeTransaction(FIX.holder.swapTransaction);
  assert.equal(msg.version, 0);
  assert.equal(msg.unsigned, true);
  assert.equal(msg.signaturesRequired, 1);
  assert.equal(msg.staticKeys[0], FIX.holder.userPublicKey);
  const jupIx = msg.instructions.find((ix) => msg.staticKeys[ix.programIndex] === JUPITER_V6);
  assert.ok(jupIx);
  const swap = readJupiterSwap(jupIx);
  assert.ok(swap);
  if (!swap) return;
  assert.equal(swap.instruction, "route");
  assert.equal(String(swap.inAmountRaw), FIX.quote.inAmount);
  assert.equal(String(swap.quotedOutRaw), FIX.quote.outAmount);
  assert.equal(swap.slippageBps, 50);
  assert.equal(String(swap.minOutRaw), FIX.quote.otherAmountThreshold);
  assert.equal(minOutFor(136457958n, 50), 135775669n);
  assert.throws(() => decodeTransaction("AAAA"));
});

test("describe: names programs and token accounts from Solana's reply; says so when the tables don't come back", async () => {
  const parsed = (mint: string, owner: string, program: string) => ({ owner: program, data: { parsed: { info: { mint, owner } } } });
  const d = await describeTransaction(FIX.holder.swapTransaction, async (_method, params) => {
    const keys = params[0] as string[];
    if (keys[0] === "FCExnUUxL3dbNKxLinmJN62U1sS9yG7diTZEV3YRjkfu") return { ok: false, detail: "429", rateLimited: true };
    return { ok: true, result: { value: [parsed(NVDAX, FIX.holder.userPublicKey, "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"), parsed("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", FIX.holder.userPublicKey, "x")] } };
  });
  assert.equal(d.signer, FIX.holder.userPublicKey);
  assert.deepEqual(d.programs.map((p) => p.name), ["Compute Budget", "Jupiter Aggregator v6"]);
  assert.equal(d.swap?.source?.ticker, "NVDAx");
  assert.equal(d.swap?.destination?.ticker, "USDC");
  assert.equal(d.swap?.minOutRaw, "135775669");
  assert.match(d.note ?? "", /address tables/);
});

test("Action headers: CORS, version and mainnet chain id; actions.json maps the API", () => {
  assert.equal(ACTION_HEADERS["Access-Control-Allow-Origin"], "*");
  assert.match(ACTION_HEADERS["Access-Control-Allow-Methods"], /GET.*POST.*OPTIONS/);
  assert.match(ACTION_HEADERS["Access-Control-Allow-Headers"], /Content-Type/);
  assert.equal(ACTION_HEADERS["X-Action-Version"], "2.4");
  assert.equal(ACTION_HEADERS["X-Blockchain-Ids"], SOLANA_MAINNET);
  assert.deepEqual(ACTIONS_JSON, { rules: [{ pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] });
});

test("Action GET: spec shape, the minimum on the button when the amount is fixed", () => {
  const p = parseSellParams(new URLSearchParams("ticker=NVDAx&raw=498593918"));
  assert.ok(p.ok);
  if (!p.ok) return;
  const g = actionGet(p.params, "https://x.vercel.app/icon.png", 677.115142);
  assert.equal(g.type, "action");
  assert.equal(g.icon, "https://x.vercel.app/icon.png");
  assert.equal(g.label, "Sell for at least $677.11 (or not at all)");
  assert.deepEqual(g.links.actions, [{ type: "transaction", label: g.label, href: "/api/actions/sell?ticker=NVDAx&raw=498593918" }]);
  assert.match(g.description, /Not for US persons\./);
  assert.equal(parseSellParams(new URLSearchParams("ticker=DOGE")).ok, false);
  assert.equal(parseSellParams(new URLSearchParams("ticker=NVDAx&raw=0")).ok, false);
  assert.equal(parseSellParams(new URLSearchParams("ticker=NVDAx&raw=1.5")).ok, false);
});

const deps = (held: bigint | null, overrides: Partial<SellDeps> = {}): SellDeps => ({
  balances: async () => (held === null ? { ok: false, detail: "x", rateLimited: true } : { ok: true, balances: held ? { NVDAx: held } : {} }),
  shares: async (_t, raw) => Number(raw) / 1e8,
  quote: async () => ({ outcome: classifyReply({ status: 200, json: { ...FIX.quote, routePlan: [] }, text: "", error: null, at: "2026-12-07T05:23:00Z" }, "h", "NVDAx")!, body: FIX.quote }),
  swap: async () => ({ ok: true, transaction: FIX.holder.swapTransaction, lastValidBlockHeight: 1, simulationError: null, simulationSlot: 2, host: "h" }),
  ...overrides,
});
const NVDA_100 = { ticker: "NVDAx" as const, raw: 100_000_000n };

test("Action POST: returns Jupiter's transaction for the account, with the minimum in the message", async () => {
  let built: { body: unknown; account: string } | null = null;
  const r = await postSell(NVDA_100, { account: SAMPLE_SIGNER }, deps(500_000_000n, { swap: async (body, account) => { built = { body, account }; return deps(1n).swap(body, account); } }));
  assert.equal(r.status, 200);
  if (r.status !== 200) return;
  assert.equal(r.body.type, "transaction");
  assert.equal(r.body.transaction, FIX.holder.swapTransaction);
  assert.equal(r.body.message, "Sells 1 NVDAx for at least $135.77 in USDC through Jupiter. Nothing happens unless you sign it.");
  assert.deepEqual(built, { body: FIX.quote, account: SAMPLE_SIGNER });
  assert.equal(r.body.details.minOutUsdcRaw, "135775669");
});

test("Action POST: honest refusals, never a made-up transaction", async () => {
  assert.equal((await postSell(NVDA_100, { account: "nope" }, deps(1n))).status, 400);
  assert.equal((await postSell(NVDA_100, {}, deps(1n))).status, 400);
  const none = await postSell(NVDA_100, { account: SAMPLE_SIGNER }, deps(0n));
  assert.deepEqual(none, { status: 422, body: { message: "This wallet holds no NVDAx, so there's nothing to sell." } });
  assert.equal((await postSell(NVDA_100, { account: SAMPLE_SIGNER }, deps(5n))).status, 422);
  assert.equal((await postSell(NVDA_100, { account: SAMPLE_SIGNER }, deps(null))).status, 503);
  const noRoute = await postSell(NVDA_100, { account: SAMPLE_SIGNER }, deps(500_000_000n, {
    quote: async () => ({ outcome: classifyReply({ status: 400, json: { error: "No routes found", errorCode: "NO_ROUTES_FOUND" }, text: "", error: null, at: "t" }, "h", "NVDAx")!, body: null }),
  }));
  assert.equal(noRoute.status, 422);
  const down = await postSell(NVDA_100, { account: SAMPLE_SIGNER }, deps(500_000_000n, { swap: async () => ({ ok: false, detail: "503" }) }));
  assert.equal(down.status, 503);
  const all = await postSell({ ticker: "NVDAx", raw: null }, { account: SAMPLE_SIGNER }, deps(7n));
  assert.equal(all.status === 200 && all.body.details.inAmountRaw, "7");
});

test("wallet source: paste parsing and links", () => {
  assert.deepEqual(parseSource(""), { ok: true, source: { kind: "sample" } });
  assert.deepEqual(parseSource(` ${SAMPLE_SIGNER} `), { ok: true, source: { kind: "wallet", address: SAMPLE_SIGNER } });
  assert.equal(parseSource("hello").ok, false);
  assert.equal(holdingsHref({ kind: "sample" }, "NVDAx"), "/holdings/NVDAx");
  assert.equal(holdingsHref({ kind: "wallet", address: SAMPLE_SIGNER }), `/holdings?wallet=${SAMPLE_SIGNER}`);
});

test("the Not sent path shows no finished sale, says nothing was signed or sent, and carries the steps line", () => {
  const view = readFileSync(new URL("../src/app/holdings/[ticker]/decide-view.tsx", import.meta.url), "utf8");
  const shown = view.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(shown, /\bsold\b|success|\bdone\b|confirmed|complete|congrat/i);
  assert.match(view, /Not sent/);
  assert.match(view, /Nothing was signed or sent\./);
  assert.match(view, /AVERAGE_LINE/);
  assert.equal(AVERAGE_LINE, "CoinGecko's price is an average across markets. Selling pays Jupiter's quote.");
  for (const f of ["../src/app/holdings/page.tsx", "../src/app/holdings/[ticker]/decide-view.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const needed of ["CREDIT", "GT_CREDIT", "NOT_FOR_US"]) assert.match(src, new RegExp(`\\{${needed}\\}`), `${f} ${needed}`);
    assert.doesNotMatch(src, /\{?[^a-z]-\s*(h\.|holding\.)?quote\.outUsdc|marketUsd\s*-/, `${f} subtracts the two figures`);
  }
});
