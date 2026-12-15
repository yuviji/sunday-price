import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACTION_HEADERS, ACTIONS_JSON, actionGet, parseSellParams, postSell, type SellDeps, slippageFor, SOLANA_MAINNET } from "../src/lib/actions.ts";
import { base58Decode, base58Encode, isAddress } from "../src/lib/base58.ts";
import { SAMPLE_WALLET, TOKENS } from "../src/lib/constants.ts";
import { AVERAGE_LINE, buttonLabel } from "../src/lib/copy.ts";
import { fridayValue, marketValue, SAMPLE, sampleRaw } from "../src/lib/holdings.ts";
import { noTransactionPanel, notSentPanel, plainSimulationError } from "../src/lib/not-sent.ts";
import { classifyReply } from "../src/lib/jupiter.ts";
import { parseBalances, parseMints, sharesForRaw } from "../src/lib/solana.ts";
import { holdingsHref, parseSource } from "../src/lib/source.ts";
import { decodeTransaction, describeTransaction, JUPITER_V6, minOutFor, readJupiterSwap } from "../src/lib/tx.ts";

const FIX = JSON.parse(readFileSync(new URL("./fixtures/jupiter-swap-nvdax.json", import.meta.url), "utf8"));
const NVDAX = TOKENS.NVDAx.mint;

test("base58 round-trips a real address and rejects junk", () => {
  const bytes = base58Decode(SAMPLE_WALLET);
  assert.equal(bytes?.length, 32);
  assert.equal(base58Encode(bytes as Uint8Array), SAMPLE_WALLET);
  assert.ok(isAddress("11111111111111111111111111111111"));
  assert.ok(!isAddress("not-an-address"));
  assert.ok(!isAddress("0OIl0OIl0OIl0OIl0OIl0OIl0OIl0OIl"));
  assert.ok(!isAddress(`${SAMPLE_WALLET}x`));
  assert.equal(SAMPLE_WALLET, FIX.sample_wallet.userPublicKey);
});

test("shares = raw / 10^8 × the multiplier, matching the RPC's own uiAmount (Dec 6 read)", () => {
  // A real getTokenAccountsByOwner read on Dec 6, NVDAx: amount 9711370582, uiAmount 97.38757565; NVDAx newMultiplier in force.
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
  assert.equal(q.minOutUsdcRaw, "135252782");
  // Spec 4b: the visible label drops "(or not at all)"; the button's aria-label keeps it.
  assert.equal(buttonLabel(q.minOutUsdc as number), "Sell for at least $135.25");
  assert.equal(buttonLabel(677.999999), "Sell for at least $677.99");
  assert.equal(buttonLabel(677.4), "Sell for at least $677.40");
  assert.match(readFileSync(new URL("../src/app/holdings/[ticker]/decide-view.tsx", import.meta.url), "utf8"), /aria-label=\{[^}]*buttonLabel\([^)]*\)\)\} \(or not at all\)`/);
});

const TX = FIX.sample_wallet.swapTransaction as string;

test("the recorded Jupiter transaction decodes: unsigned, the sample wallet signs, Jupiter's route with the minimum", () => {
  const msg = decodeTransaction(TX);
  assert.equal(msg.version, 0);
  assert.equal(msg.unsigned, true);
  assert.equal(msg.signaturesRequired, 1);
  assert.equal(msg.staticKeys[0], SAMPLE_WALLET);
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

const missing = async () => ({ ok: true as const, result: { value: [null, null] } });

test("describe: names the programs; token accounts that don't exist yet are said to be missing, not invented", async () => {
  const d = await describeTransaction(TX, async (_m, params) => ((params[0] as string[])[0] === "FCExnUUxL3dbNKxLinmJN62U1sS9yG7diTZEV3YRjkfu" ? { ok: false, detail: "429", rateLimited: true } : missing()));
  assert.equal(d.signer, SAMPLE_WALLET);
  assert.deepEqual(d.programs.map((p) => p.name), ["Compute Budget", "Associated Token Account", "Jupiter Aggregator v6"]);
  assert.equal(d.swap?.source?.exists, false);
  assert.equal(d.swap?.destination?.exists, false);
  assert.equal(d.swap?.minOutRaw, FIX.quote.otherAmountThreshold);
  assert.match(d.note ?? "", /address tables/);
});

/** The fixture with Jupiter's route discriminator swapped for bytes we don't know, like a future route_v2. */
function unknownRoute(): string {
  const buf = Buffer.from(TX, "base64");
  const at = buf.indexOf(Buffer.from("e517cb977ae3ad2a", "hex"));
  assert.ok(at > 0);
  Buffer.from("0102030405060708", "hex").copy(buf, at);
  return buf.toString("base64");
}

const post = (over: Record<string, unknown> = {}) => ({
  type: "transaction" as const,
  transaction: TX,
  message: "m",
  details: {
    ticker: "NVDAx" as const, account: SAMPLE_WALLET, sample: true, heldRaw: "0", inAmountRaw: FIX.quote.inAmount,
    minOutUsdcRaw: FIX.quote.otherAmountThreshold, slippageBps: 50, quotedAt: "2026-12-07T06:01:00Z", lastValidBlockHeight: FIX.sample_wallet.lastValidBlockHeight,
    simulationError: FIX.sample_wallet.simulationError.error as string | null, simulationSlot: FIX.sample_wallet.simulationSlot, ...over,
  },
});
const FINISHED = /\bsold\b|success|\bdone\b|confirmed|complete|congrat/i;
const words = (p: ReturnType<typeof noTransactionPanel>) => [p.word, p.lead, p.who, ...p.rows.flatMap((r) => [r.label, r.value, r.note ?? ""]), ...p.notes].join("\n");

test("Not sent panel for the empty sample wallet: Jupiter's real failure, said plainly, never a pass", async () => {
  const tx = await describeTransaction(TX, missing);
  const p = notSentPanel(post(), tx, "NVDAx", 1.0028200945446666 / 1e8, "sample");
  const text = words(p);
  assert.equal(p.word, "Not sent");
  assert.equal(p.lead, "Here's the exact sale.");
  assert.equal(p.who, "No wallet pasted, so we built this for a public wallet (D91D…neJy). It's empty today, so this would fail if anyone signed it.");
  assert.match(check_note(p), /^That wallet holds no NVDAx yet\./);
  const check = p.rows.find((r) => r.label === "Jupiter's check");
  assert.equal(check?.value, "This would fail today");
  assert.match(check?.note ?? "", /no SOL/);
  assert.doesNotMatch(text, /no error/);
  assert.equal(p.rows.find((r) => r.label === "For at least")?.value, "$135.252782 in USDC");
  assert.equal(p.rows.find((r) => r.label === "Signer")?.value, "D91D…neJy");
  assert.doesNotMatch(text, new RegExp(SAMPLE_WALLET));
  assert.doesNotMatch(text, FINISHED);
  assert.doesNotMatch(text, /\bfees?\b/i);
});

const check_note = (p: ReturnType<typeof noTransactionPanel>) => p.rows.find((r) => r.label === "Jupiter's check")?.note ?? "";

test("Not sent panel: a built minimum above the button's says why, in one line; equal says nothing", async () => {
  const tx = await describeTransaction(TX, missing);
  const capped = notSentPanel(post(), tx, "NVDAx", 1e-8, "sample", "135000000");
  assert.equal(capped.notes[0], "$0.252782 above the button's $135.00: the price rose since the page loaded, so Jupiter's usual 0.50% allowance already lands above it. The chain enforces this transaction's own minimum.");
  const higher = notSentPanel(post({ slippageBps: 49 }), tx, "NVDAx", 1e-8, "sample", "135200000");
  assert.equal(higher.notes[0], "$0.052782 above the button's $135.20: Jupiter sets slippage in whole steps of 0.01%, and this is the nearest step at or above the button. The chain enforces this transaction's own minimum.");
  assert.deepEqual(notSentPanel(post(), tx, "NVDAx", 1e-8, "sample", FIX.quote.otherAmountThreshold).notes, tx.note ? [tx.note] : []);
  assert.doesNotMatch(words(higher), FINISHED);
});

test("Not sent panel when the simulation passes, and when the minimum can't be verified", async () => {
  const tx = await describeTransaction(TX, missing);
  const ok = notSentPanel(post({ heldRaw: "500000000", simulationError: null, sample: false }), tx, "NVDAx", 1e-8, "wallet");
  assert.equal(ok.rows.find((r) => r.label === "Jupiter's check")?.value, "Simulated on mainnet with no error");
  assert.doesNotMatch(words(ok), FINISHED);
  const mismatch = notSentPanel(post({ minOutUsdcRaw: "1" }), tx, "NVDAx", 1e-8, "sample");
  assert.equal(mismatch.rows.find((r) => r.label === "For at least")?.value, "We couldn't verify the minimum in this transaction");
  const odd = await describeTransaction(unknownRoute(), missing);
  assert.equal(odd.swap, null);
  assert.match(odd.note ?? "", /couldn't read the amounts/);
  const oddPanel = notSentPanel(post(), odd, "NVDAx", 1e-8, "sample");
  assert.equal(oddPanel.rows.find((r) => r.label === "For at least")?.value, "We couldn't verify the minimum in this transaction");
  assert.doesNotMatch(words(oddPanel), FINISHED);
  const err = noTransactionPanel("This wallet holds no NVDAx, so there's nothing to sell.");
  assert.match(err.lead, /Nothing left your wallet\./);
  assert.doesNotMatch(words(err), FINISHED);
  assert.equal(plainSimulationError("custom program error: 0x1789"), "Jupiter's simulation said: custom program error: 0x1789");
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
  const g = actionGet(p.params, "https://x.vercel.app/icon.png", "677115142");
  assert.equal(g.type, "action");
  assert.equal(g.icon, "https://x.vercel.app/icon.png");
  assert.equal(g.label, "Sell NVDAx");
  assert.deepEqual(g.links.actions, [{ type: "transaction", label: "Sell for at least $677.11", href: "/api/actions/sell?ticker=NVDAx&raw=498593918&min=677115142" }]);
  assert.ok(g.links.actions[0].label.split(" ").length <= 5);
  assert.match(g.description, /Not for US persons\./);
  assert.match(g.description, /Quotes: Jupiter\./);
  assert.doesNotMatch(g.description, /Powered by/);
  assert.equal(parseSellParams(new URLSearchParams("ticker=DOGE")).ok, false);
  assert.equal(parseSellParams(new URLSearchParams("ticker=NVDAx&raw=0")).ok, false);
  assert.equal(parseSellParams(new URLSearchParams("ticker=NVDAx&raw=1.5")).ok, false);
  assert.equal(parseSellParams(new URLSearchParams("ticker=NVDAx&min=-1")).ok, false);
});

const deps = (held: bigint | null, overrides: Partial<SellDeps> = {}): SellDeps => ({
  balances: async () => (held === null ? { ok: false, detail: "x", rateLimited: true } : { ok: true, balances: held ? { NVDAx: held } : {} }),
  shares: async (_t, raw) => Number(raw) / 1e8,
  quote: async () => ({ outcome: classifyReply({ status: 200, json: { ...FIX.quote, routePlan: [] }, text: "", error: null, at: "2026-12-07T05:23:00Z" }, "h", "NVDAx")!, body: FIX.quote }),
  swap: async () => ({ ok: true, transaction: TX, lastValidBlockHeight: 1, simulationError: null, simulationSlot: 2, host: "h" }),
  ...overrides,
});
const NVDA_100 = { ticker: "NVDAx" as const, raw: 100_000_000n, min: null };
const STRANGER = "HLjWXnxKGbD95qfqy2gtUxoQkHTaV6G55JmpYKkYXLGY";

test("Action POST: returns Jupiter's transaction for the account, with the minimum in the message", async () => {
  let built: { body: unknown; account: string } | null = null;
  const r = await postSell(NVDA_100, { account: STRANGER }, deps(500_000_000n, { swap: async (body, account) => { built = { body, account }; return deps(1n).swap(body, account); } }));
  assert.equal(r.status, 200);
  if (r.status !== 200) return;
  assert.equal(r.body.type, "transaction");
  assert.equal(r.body.transaction, TX);
  assert.equal(r.body.message, "Sells 1 NVDAx for at least $135.25 in USDC through Jupiter. Nothing happens unless you sign it.");
  assert.deepEqual(built, { body: FIX.quote, account: STRANGER });
  assert.equal(r.body.details.minOutUsdcRaw, "135252782");
});

test("Action POST: honest refusals, never a made-up transaction", async () => {
  assert.equal((await postSell(NVDA_100, { account: "nope" }, deps(1n))).status, 400);
  assert.equal((await postSell(NVDA_100, {}, deps(1n))).status, 400);
  const none = await postSell(NVDA_100, { account: STRANGER }, deps(0n));
  assert.deepEqual(none, { status: 422, body: { message: "This wallet holds no NVDAx, so there's nothing to sell." } });
  assert.equal((await postSell(NVDA_100, { account: STRANGER }, deps(5n))).status, 422);
  assert.equal((await postSell(NVDA_100, { account: STRANGER }, deps(null))).status, 503);
  const noRoute = await postSell(NVDA_100, { account: STRANGER }, deps(500_000_000n, {
    quote: async () => ({ outcome: classifyReply({ status: 400, json: { error: "No routes found", errorCode: "NO_ROUTES_FOUND" }, text: "", error: null, at: "t" }, "h", "NVDAx")!, body: null }),
  }));
  assert.equal(noRoute.status, 422);
  const down = await postSell(NVDA_100, { account: STRANGER }, deps(500_000_000n, { swap: async () => ({ ok: false, detail: "503" }) }));
  assert.equal(down.status, 503);
  const all = await postSell({ ticker: "NVDAx", raw: null, min: null }, { account: STRANGER }, deps(7n));
  assert.equal(all.status === 200 && all.body.details.inAmountRaw, "7");
});

test("Action POST: the team's sample wallet is built even when it holds too little, and says so in the details", async () => {
  const r = await postSell(NVDA_100, { account: SAMPLE_WALLET }, deps(0n));
  assert.equal(r.status, 200);
  if (r.status === 200) {
    assert.equal(r.body.details.sample, true);
    assert.equal(r.body.details.heldRaw, "0");
  }
  const whole = await postSell({ ticker: "NVDAx", raw: null, min: null }, { account: SAMPLE_WALLET }, deps(0n));
  assert.equal(whole.status, 422);
});

/** A Jupiter stand-in that honours slippageBps the way Jupiter does: threshold = ceil(out × (10000 − bps) / 10000). */
const jupiterAt = (outs: bigint[], asked: number[]) => async (_t: string, _r: bigint, bps: number) => {
  asked.push(bps);
  const out = outs[Math.min(asked.length - 1, outs.length - 1)];
  const json = { inAmount: "100000000", outAmount: String(out), otherAmountThreshold: String(minOutFor(out, bps)), slippageBps: bps, priceImpactPct: "0", routePlan: [] };
  return { outcome: classifyReply({ status: 200, json, text: "", error: null, at: "2026-12-07T06:30:00Z" }, "h", "NVDAx")!, body: json };
};

test("slippageFor: the smallest minimum at or above the button, in whole bps, clamped to 0..50", () => {
  assert.equal(slippageFor(680_000_000n, 676_600_000n), 50);
  assert.equal(slippageFor(680_000_000n, 600_000_000n), 50); // a far lower button never loosens past 50
  assert.equal(slippageFor(680_000_000n, 680_000_000n), 0);
  assert.equal(slippageFor(680_000_000n, 679_000_000n), 14);
  for (const [out, min] of [[680_123_457n, 677_000_001n], [135_932_444n, 135_300_000n], [999_999n, 995_001n], [680_000_000n, 679_999_999n]]) {
    const bps = slippageFor(out, min);
    assert.ok(bps >= 0 && bps <= 50);
    assert.ok(minOutFor(out, bps) >= min, `${out} ${min} ${bps}`);
    if (bps < 50) assert.ok(bps === 0 || minOutFor(out, bps + 1) < min, `bps+1 would also clear: ${out} ${min}`);
  }
});

test("Action POST with the pressed minimum: fresh quote at or above it builds with threshold ≥ min, as close as whole bps allow", async () => {
  const asked: number[] = [];
  let builtWith: unknown = null;
  const r = await postSell({ ...NVDA_100, min: 676_700_000n }, { account: STRANGER }, deps(500_000_000n, {
    quote: jupiterAt([680_010_000n], asked),
    swap: async (b, a) => { builtWith = b; return deps(1n).swap(b, a); },
  }));
  assert.equal(r.status, 200);
  if (r.status !== 200) return;
  const threshold = BigInt(r.body.details.minOutUsdcRaw ?? "0");
  assert.ok(threshold >= 676_700_000n);
  assert.equal(r.body.details.slippageBps, 48);
  assert.equal(threshold, minOutFor(680_010_000n, 48));
  assert.ok(threshold - 676_700_000n < 68_001n, "within one bp of the quote");
  assert.deepEqual(asked, [50, 48]);
  assert.equal((builtWith as { slippageBps: number }).slippageBps, 48);
});

test("Action POST: the quote itself below the pressed minimum is 409 and builds nothing; no min keeps 50 bps", async () => {
  let builds = 0;
  const swap = async (b: unknown, a: string) => { builds++; return deps(1n).swap(b, a); };
  const moved = await postSell({ ...NVDA_100, min: 680_000_001n }, { account: STRANGER }, deps(500_000_000n, { quote: jupiterAt([680_000_000n], []), swap }));
  assert.equal(moved.status, 409);
  assert.equal(builds, 0);
  if (moved.status === 409) {
    assert.equal(moved.body.minOutUsdcRaw, String(minOutFor(680_000_000n, 50)));
    assert.match(moved.body.message, /^The price moved\. The least this sale can pay is now \$676\.60\.$/);
  }
  const asked: number[] = [];
  const plain = await postSell(NVDA_100, { account: STRANGER }, deps(500_000_000n, { quote: jupiterAt([680_000_000n], asked), swap }));
  assert.equal(plain.status, 200);
  assert.deepEqual(asked, [50]);
  const exact = await postSell({ ...NVDA_100, min: 680_000_000n }, { account: STRANGER }, deps(500_000_000n, { quote: jupiterAt([680_000_000n], []), swap }));
  assert.equal(exact.status === 200 && exact.body.details.slippageBps, 0);
});

test("Action POST: a quote that drops between the tries still never builds below the button", async () => {
  let builds = 0;
  const swap = async (b: unknown, a: string) => { builds++; return deps(1n).swap(b, a); };
  // 50 bps quote fine, then the tightened re-quotes come back lower each time.
  const r = await postSell({ ...NVDA_100, min: 679_000_000n }, { account: STRANGER }, deps(500_000_000n, { quote: jupiterAt([680_000_000n, 679_500_000n, 679_100_000n], []), swap }));
  if (r.status === 200) assert.ok(BigInt(r.body.details.minOutUsdcRaw ?? "0") >= 679_000_000n);
  else assert.equal(r.status, 409);
  assert.equal(builds, r.status === 200 ? 1 : 0);
});

test("wallet source: paste parsing and links", () => {
  assert.deepEqual(parseSource(""), { ok: true, source: { kind: "sample" } });
  assert.deepEqual(parseSource(` ${SAMPLE_WALLET} `), { ok: true, source: { kind: "wallet", address: SAMPLE_WALLET } });
  assert.equal(parseSource("hello").ok, false);
  assert.equal(holdingsHref({ kind: "sample" }, "NVDAx"), "/holdings/NVDAx");
  assert.equal(holdingsHref({ kind: "wallet", address: SAMPLE_WALLET }), `/holdings?wallet=${SAMPLE_WALLET}`);
});

test("the Not sent path shows no finished sale, says nothing was signed or sent, and carries the steps line", () => {
  const view = readFileSync(new URL("../src/app/holdings/[ticker]/decide-view.tsx", import.meta.url), "utf8");
  for (const f of ["../src/app/holdings/[ticker]/decide-view.tsx", "../src/lib/not-sent.ts", "../src/lib/actions.ts", "../src/lib/tx.ts", "../src/lib/copy.ts"]) {
    const shown = readFileSync(new URL(f, import.meta.url), "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(shown, FINISHED, f);
  }
  assert.match(readFileSync(new URL("../src/lib/not-sent.ts", import.meta.url), "utf8"), /Not sent[\s\S]*Nothing left your wallet\./);
  // The decoded sale always carries the stamp and the line that nothing left the wallet.
  assert.match(view, /Not sent<\/p>/);
  assert.match(view, /\{NOTHING_SENT\}/);
  assert.match(view, /AVERAGE_LINE/);
  assert.equal(AVERAGE_LINE, "CoinGecko's price is an average across markets. Selling pays Jupiter's quote.");
  for (const f of ["../src/app/holdings/page.tsx", "../src/app/holdings/[ticker]/decide-view.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /<Credit also=\{\["Jupiter"\]\} \/>/, `${f} credit`);
    assert.doesNotMatch(src, /\{?[^a-z]-\s*(h\.|holding\.)?quote\.outUsdc|marketUsd\s*-/, `${f} subtracts the two figures`);
  }
});
