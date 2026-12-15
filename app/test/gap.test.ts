import assert from "node:assert/strict";
import { test } from "node:test";
import { andList, checkedLine, routeVenues } from "../src/lib/format.ts";
import { gapFor, gapLines, MOVE_FLOOR_PCT, percent, REAL_IMPACT_PCT } from "../src/lib/gap.ts";
import type { HttpResult } from "../src/lib/http.ts";
import { classifyReply } from "../src/lib/jupiter.ts";
import { queryString } from "../src/lib/request.ts";

const words = /\b(fee|fees|cost|costs|loss|haircut|trap|safe)\b/i;

// Jupiter's reply for $1,000,000 of AAPLx (the Friday bag) on Sat Dec 5 2026, 9:32 PM PT.
const AAPLX_1M: HttpResult = {
  status: 200,
  json: {
    inAmount: "288302849000",
    outAmount: "261201836879",
    priceImpactPct: "0.7388760379073611",
    contextSlot: 0,
    routePlan: [
      { swapInfo: { ammKey: "CKwJZwm7oj3nu4653N1EpDrqXbXAYXoPFiPeEnLouF8y", label: "Raydium CLMM" }, percent: 19 },
      { swapInfo: { ammKey: "42aVSC3B1Bzs3MsVeMo9132sbLFbSK8Lumyxp4HCaiXp", label: "Manifest" }, percent: 76 },
      { swapInfo: { ammKey: "ApniVWuZbZoruTAJdyJcLBA4AVw4DKGdV5fHxo6qrAZT", label: "Raydium CLMM" }, percent: 5 },
    ],
  },
  text: "",
  error: null,
  at: "2026-12-06T05:32:05.323Z",
};

// Friday's per-share prices from the committed reference file.
const FRIDAY = { AAPLx: 345.5436194770065, NVDAx: 138.98144795625424, CRCLx: 44.6504707045553 };
/** CoinGecko's price per share `pct` percent away from Friday's. */
const cg = (friday: number, pct: number) => friday * (1 + pct / 100);
const impactLine = (pct: string) => `Selling this much at once pushes the price down as it fills: on average ${pct} below Jupiter's price today.`;

function check(lines: string[]) {
  for (const line of lines) assert.doesNotMatch(line, words);
  // Only the total carries dollars: no line splits it into dollar parts.
  for (const line of lines.slice(1)) assert.doesNotMatch(line, /\$/);
}

test("film.py's 0.1% impact threshold and a 0.5% move floor, wider than the 0.34-point Jupiter–CoinGecko gap", () => {
  assert.equal(REAL_IMPACT_PCT, 0.1);
  assert.equal(MOVE_FLOOR_PCT, 0.5);
  assert.ok(MOVE_FLOOR_PCT > 0.34);
});

test("AAPLx $1,000: a 0.0477% impact and CoinGecko up 0.35% against a total that is down: the total only", () => {
  const lines = gapLines(gapFor(999.04, 1000, FRIDAY.AAPLx, cg(FRIDAY.AAPLx, 0.35), 0.0477), 1000);
  assert.deepEqual(lines, ["$0.96 less than the Dec 4 $1,000."]);
});

test("NVDAx $100: CoinGecko down 3.5%, no impact: the total and the move", () => {
  const lines = gapLines(gapFor(96.3, 100, FRIDAY.NVDAx, cg(FRIDAY.NVDAx, -3.5), 0), 100);
  assert.deepEqual(lines, ["$3.70 less than the Dec 4 $100.", "Price moved since Dec 4: CoinGecko has it down 3.5%."]);
  check(lines);
});

test("CRCLx $1,000,000: CoinGecko down 2.9% and a 7.6% impact: all three lines", () => {
  const lines = gapLines(gapFor(898229, 1_000_000, FRIDAY.CRCLx, cg(FRIDAY.CRCLx, -2.9), 7.6), 1_000_000);
  assert.deepEqual(lines, [
    "$101,771.00 less than the Dec 4 $1,000,000.",
    "Price moved since Dec 4: CoinGecko has it down 2.9%.",
    impactLine("7.6%"),
  ]);
  check(lines);
});

test("AAPLx $1,000,000: CoinGecko up 0.3% (under the floor, and the wrong way) and a 73.9% impact: total and impact", () => {
  const lines = gapLines(gapFor(261175, 1_000_000, FRIDAY.AAPLx, cg(FRIDAY.AAPLx, 0.3), 73.9), 1_000_000);
  assert.deepEqual(lines, ["$738,825.00 less than the Dec 4 $1,000,000.", impactLine("73.9%")]);
  check(lines);
});

test("Jupiter's real AAPLx $1,000,000 reply reads the same", () => {
  const q = classifyReply(AAPLX_1M, "https://lite-api.jup.ag", "AAPLx");
  assert.equal(q?.kind, "ok");
  if (q?.kind !== "ok") return;
  assert.equal(q.outUsdc, 261201.836879);
  assert.deepEqual(gapLines(gapFor(q.outUsdc, 1_000_000, FRIDAY.AAPLx, cg(FRIDAY.AAPLx, 0.29), q.priceImpactPct), 1_000_000), [
    "$738,798.16 less than the Dec 4 $1,000,000.",
    impactLine("73.9%"),
  ]);
  assert.equal(routeVenues(q.route), "Raydium CLMM and Manifest");
});

test("no CoinGecko price: no move line", () => {
  for (const missing of [null, undefined, Number.NaN, 0]) {
    const gap = gapFor(96.3, 100, FRIDAY.NVDAx, missing, 0);
    assert.equal(gap.movePct, null);
    assert.deepEqual(gapLines(gap, 100), ["$3.70 less than the Dec 4 $100."]);
  }
});

test("a rise: more than Friday, CoinGecko up, and a real impact still below Jupiter's price", () => {
  const lines = gapLines(gapFor(103.2, 100, 100, 103.4, 0.35), 100);
  assert.deepEqual(lines, ["$3.20 more than the Dec 4 $100.", "Price moved since Dec 4: CoinGecko has it up 3.4%.", impactLine("0.35%")]);
  check(lines);
});

test("the move line needs 0.5% and the total's direction", () => {
  const lines = (pct: number, proceeds = 99) => gapLines(gapFor(proceeds, 100, 100, 100 + pct, 0), 100);
  assert.deepEqual(lines(-0.49), ["$1.00 less than the Dec 4 $100."]);
  assert.deepEqual(lines(-0.5), ["$1.00 less than the Dec 4 $100.", "Price moved since Dec 4: CoinGecko has it down 0.50%."]);
  assert.deepEqual(lines(0.8), ["$1.00 less than the Dec 4 $100."]);
  assert.deepEqual(lines(0.8, 101), ["$1.00 more than the Dec 4 $100.", "Price moved since Dec 4: CoinGecko has it up 0.80%."]);
  assert.deepEqual(lines(-2, 100), ["The same as the Dec 4 $100."]);
});

test("the impact line starts at exactly 0.1%; a missing, negative or impossible impact shows none", () => {
  const lines = (impact: number | null) => gapLines(gapFor(99, 100, 100, 100, impact), 100);
  assert.deepEqual(lines(0.1), ["$1.00 less than the Dec 4 $100.", impactLine("0.10%")]);
  for (const impact of [0.0999, null, -0.3, 100, Number.NaN]) assert.deepEqual(lines(impact), ["$1.00 less than the Dec 4 $100."], String(impact));
});

test("percentages: one decimal from 1%, two below, no sign", () => {
  assert.equal(percent(73.88760379073611), "73.9%");
  assert.equal(percent(1), "1.0%");
  assert.equal(percent(-2.9), "2.9%");
  assert.equal(percent(0.35), "0.35%");
  assert.equal(percent(0.1), "0.10%");
});

test("the route line names every exchange once, in order", () => {
  assert.equal(routeVenues([{ label: "GoonFi V2" }]), "GoonFi V2");
  assert.equal(routeVenues([{ label: "Orca" }, { label: "Orca" }]), "Orca");
  assert.equal(routeVenues([{ label: "Raydium CLMM" }, { label: "Manifest" }, { label: "Orca" }, { label: "Manifest" }]), "Raydium CLMM, Manifest and Orca");
  assert.equal(routeVenues([{ label: "unknown" }]), "");
  assert.equal(routeVenues([]), "");
  assert.equal(andList(["A", "B"]), "A and B");
});

test("Can't sell's stamp says Checked, since nothing was quoted", () => {
  assert.equal(checkedLine("2026-12-06T05:23:00Z"), "Checked Saturday 9:23 PM PT");
});

test("the lowercase redirect keeps the query string", () => {
  assert.equal(queryString({ amount: "1" }), "?amount=1");
  assert.equal(queryString({ amount: "250", state: "stale" }), "?amount=250&state=stale");
  assert.equal(queryString({ amount: ["1", "2"] }), "?amount=1&amount=2");
  assert.equal(queryString({}), "");
  assert.equal(queryString({ x: undefined }), "");
});
