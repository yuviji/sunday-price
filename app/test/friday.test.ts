import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fileWithoutCandle } from "../src/lib/answer.ts";
import { FRIDAY_LABEL, TICKERS, type Ticker, UNAVAILABLE } from "../src/lib/constants.ts";
import { ptTime } from "../src/lib/format.ts";
import { evaluateOnchainTicker, FRIDAY_FILE, fridayRef, type OnchainFile, rawInFor } from "../src/lib/friday.ts";

const repo = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const ORIGINAL = repo("data/friday-backfill/onchain-reference.v1.json");
const COPY = fileURLToPath(new URL("../src/data/onchain-reference.v1.json", import.meta.url));
const original = JSON.parse(readFileSync(ORIGINAL, "utf8"));
const rule = await import(repo("data/friday-backfill/onchain_rule.mjs"));

const BAGS: Record<Ticker, string> = {
  NVDAx: "71749708", SPYx: "13607721", CRCLx: "223961804", TSLAx: "24458084", QQQx: "15189348", AAPLx: "28830284",
};
const MINUTES: Record<Ticker, string> = {
  NVDAx: "12:59 PM PT", SPYx: "12:58 PM PT", CRCLx: "12:59 PM PT", TSLAx: "12:59 PM PT", QQQx: "12:58 PM PT", AAPLx: "12:56 PM PT",
};

test("the page's Friday file is byte-identical to data/friday-backfill/onchain-reference.v1.json", () => {
  assert.equal(readFileSync(COPY, "utf8"), readFileSync(ORIGINAL, "utf8"));
  assert.deepEqual(FRIDAY_FILE, original);
});

test("label is exact and never says close or official", () => {
  assert.equal(FRIDAY_LABEL, "Friday · 1:00 PM PT · on-chain price");
  assert.equal(FRIDAY_FILE.label, FRIDAY_LABEL);
  assert.equal(rule.LABEL, FRIDAY_LABEL);
  assert.doesNotMatch(FRIDAY_LABEL, /\b(close|closed|official)\b/i);
  assert.equal(UNAVAILABLE, rule.UNAVAILABLE);
});

test("all six pass today, with the real candle minute and per-share price", () => {
  for (const t of TICKERS) {
    const ref = fridayRef(t);
    assert.ok(ref.ok, `${t} should pass`);
    if (!ref.ok) continue;
    assert.equal(ptTime(ref.candleStartPt), MINUTES[t], t);
    assert.equal(ref.priceUiShare, original.tickers[t].price_usd_per_ui_share, t);
    assert.equal(ref.pool.address, original.tickers[t].pool.address, t);
  }
});

test("raw_in for $100 equals the Friday bag for all six names", () => {
  const verification = JSON.parse(readFileSync(repo("data/friday-backfill/verification.json"), "utf8"));
  for (const t of TICKERS) {
    const ref = fridayRef(t);
    assert.ok(ref.ok);
    if (!ref.ok) continue;
    const raw = rawInFor(100, ref.closeUsdPerRawToken).toString();
    assert.equal(raw, BAGS[t], t);
    assert.equal(raw, original.tickers[t].shares_for_100.raw_token_amount, t);
    assert.equal(raw, String(verification[t].raw_token_amount), t);
  }
});

test("$1,000 of AAPLx is the 288,302,849 raw (Round 4 thin-card check)", () => {
  const ref = fridayRef("AAPLx");
  assert.ok(ref.ok);
  if (ref.ok) assert.equal(rawInFor(1000, ref.closeUsdPerRawToken), 288302849n);
});

function broken(ticker: Ticker, edit: (row: Record<string, any>) => void): OnchainFile {
  const file = structuredClone(original);
  edit(file.tickers[ticker]);
  return file;
}

test("the port agrees with onchain_rule.mjs on the real file and on broken copies", () => {
  const cases: [string, OnchainFile][] = [
    ["real", original],
    ["no candle", broken("NVDAx", (r) => { r.candle = null; })],
    ["forward filled", broken("SPYx", (r) => { r.candle.forward_filled = true; })],
    ["no volume", broken("CRCLx", (r) => { r.candle.volume_usd = 0; })],
    ["after the bell", broken("TSLAx", (r) => { r.candle.start_pt = "2026-12-04T13:00:00-08:00"; r.candle.end_pt = "2026-12-04T13:01:00-08:00"; })],
    ["before the window", broken("QQQx", (r) => { r.candle.start_pt = "2026-12-04T12:54:00-08:00"; r.candle.end_pt = "2026-12-04T12:55:00-08:00"; })],
    ["no multiplier", broken("AAPLx", (r) => { delete r.scaled_ui_amount.multiplier_used; })],
    ["price mismatch", broken("NVDAx", (r) => { r.price_usd_per_ui_share = 1; })],
  ];
  for (const [name, file] of cases) {
    for (const t of TICKERS) {
      const mine = evaluateOnchainTicker(file, t);
      const theirs = rule.evaluateOnchainTicker(file, t);
      assert.equal(mine.ok, theirs.ok, `${name} ${t}`);
      if (!mine.ok) assert.equal(mine.reason, theirs.reason, `${name} ${t}`);
      else assert.equal(mine.priceUiShare, theirs.price_usd_per_ui_share, `${name} ${t}`);
    }
  }
});

test("Last close unavailable path: a name with no Friday candle gets no Friday number", () => {
  const file = fileWithoutCandle("NVDAx");
  const ref = fridayRef("NVDAx", file);
  assert.equal(ref.ok, false);
  assert.ok(!("priceUiShare" in ref));
  assert.ok(fridayRef("SPYx", file).ok, "other names still pass");
  assert.equal(FRIDAY_FILE.tickers.NVDAx?.candle?.forward_filled, false, "the committed file is not touched");
});

test("a file whose recorded pass disagrees with the rule is rejected for every name", () => {
  const file = broken("NVDAx", (r) => { r.candle = null; }); // pass stays true
  for (const t of TICKERS) {
    const ref = fridayRef(t, file);
    assert.equal(ref.ok, false, t);
    if (!ref.ok) assert.match(ref.reason, /reference file rejected/);
  }
});
