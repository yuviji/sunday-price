import assert from "node:assert/strict";
import { test } from "node:test";
import { andList, checkedLine, routeVenues } from "../src/lib/format.ts";
import { gapLines, impactPercent, REAL_IMPACT_PCT, SIGNED_USD, signedUsd, splitGap } from "../src/lib/gap.ts";
import type { HttpResult } from "../src/lib/http.ts";
import { classifyReply } from "../src/lib/jupiter.ts";
import { queryString } from "../src/lib/request.ts";

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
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

test("film.py's threshold: 0.1% of Jupiter priceImpactPct × 100", () => {
  assert.equal(REAL_IMPACT_PCT, 0.1);
});

test("a 73.9% impact splits into a small price move and the sale's own impact, still in dollars", () => {
  const q = classifyReply(AAPLX_1M, "https://lite-api.jup.ag", "AAPLx");
  assert.equal(q?.kind, "ok");
  if (q?.kind !== "ok") return;
  assert.equal(q.outUsdc, 261201.836879);
  const gap = splitGap(q.outUsdc, 1_000_000, q.priceImpactPct);
  assert.equal(gap.kind, "split");
  if (gap.kind !== "split") return;
  close(gap.drift, 298.22918485547416, 1e-4);
  close(gap.impact, -739096.3923058554, 1e-4);
  close(gap.drift + gap.impact, q.outUsdc - 1_000_000, 1e-6);
  const lines = gapLines(gap, 1_000_000);
  assert.deepEqual(lines, [
    "Price moved since Friday: +$298.23",
    "Selling this much at once pushes the price down as it fills: −$739,096.39, 73.9% of its value today, by Jupiter's estimate.",
  ]);
  for (const line of lines) assert.doesNotMatch(line, words);
  assert.equal(routeVenues(q.route), "Raydium CLMM and Manifest");
});

test("a 0.35% impact is real: two lines, percent to 2 decimals", () => {
  const gap = splitGap(990, 1000, 0.35);
  assert.equal(gap.kind, "split");
  assert.deepEqual(gapLines(gap, 1000), [
    "Price moved since Friday: −$6.52",
    "Selling this much at once pushes the price down as it fills: −$3.48, 0.35% of its value today, by Jupiter's estimate.",
  ]);
});

test("a price that rose since Friday shows a plus, with the impact still a minus", () => {
  assert.deepEqual(gapLines(splitGap(103.2, 100, 0.35), 100), [
    "Price moved since Friday: +$3.56",
    "Selling this much at once pushes the price down as it fills: −$0.36, 0.35% of its value today, by Jupiter's estimate.",
  ]);
  assert.deepEqual(gapLines(splitGap(101.25, 100, 0.005), 100), ["$1.25 more than Friday's $100.", "Price moved since Friday."]);
});

test("a 0.005% impact is price drift only: today's wording, no impact line", () => {
  const gap = splitGap(96.43, 100, 0.005);
  assert.deepEqual(gap, { kind: "drift", total: 96.43 - 100, priceMoved: true });
  assert.deepEqual(gapLines(gap, 100), ["$3.57 less than Friday's $100.", "Price moved since Friday."]);
});

// Jupiter's reply for $1,000 of AAPLx (the Friday bag): impact 0.0684%, out $999.976952. The impact (about
// −$0.68) is bigger than the whole gap (−$0.02) and the price rose (about +$0.66), so the price did not cause it.
const AAPLX_1K: HttpResult = {
  status: 200,
  json: { inAmount: "288302", outAmount: "999976952", priceImpactPct: "0.000684", contextSlot: 0, routePlan: [] },
  text: "",
  error: null,
  at: "2026-12-06T05:40:00.000Z",
};

test("under 0.1%, a gap the price move does not carry names no cause", () => {
  const q = classifyReply(AAPLX_1K, "https://lite-api.jup.ag", "AAPLx");
  assert.equal(q?.kind, "ok");
  if (q?.kind !== "ok") return;
  const gap = splitGap(q.outUsdc, 1000, q.priceImpactPct);
  assert.equal(gap.kind, "drift");
  if (gap.kind !== "drift") return;
  assert.equal(gap.priceMoved, false);
  assert.deepEqual(gapLines(gap, 1000), ["$0.02 less than Friday's $1,000."]);
  // Same at 0.0907%, out $999.73038 (live Sat Dec 5, 10:12 PM PT): impact about −$0.91, price up about $0.64.
  assert.deepEqual(gapLines(splitGap(999.73038, 1000, 0.09069531764127721), 1000), ["$0.27 less than Friday's $1,000."]);
});

test("under 0.1%, the price move is named only when it carries the gap", () => {
  // Same sign, impact well under half: NVDAx $100 live, out $96.311558 at 0.0066%.
  assert.deepEqual(gapLines(splitGap(96.311558, 100, 0.006597437635142585), 100), ["$3.69 less than Friday's $100.", "Price moved since Friday."]);
  // Same sign but the impact is over half the gap: 99.9 at 0.06% is −$0.06 impact of a −$0.10 gap.
  assert.deepEqual(gapLines(splitGap(99.9, 100, 0.06), 100), ["$0.10 less than Friday's $100."]);
  // No impact figure: no cause.
  assert.deepEqual(gapLines(splitGap(96, 100, null), 100), ["$4.00 less than Friday's $100."]);
});

test("missing, negative or just-under-threshold impact is drift; exactly 0.1% is real", () => {
  assert.equal(splitGap(96, 100, null).kind, "drift");
  assert.equal(splitGap(96, 100, -0.3).kind, "drift");
  assert.equal(splitGap(96, 100, 0.0999).kind, "drift");
  assert.equal(splitGap(96, 100, 0.1).kind, "split");
  assert.deepEqual(gapLines(splitGap(100, 100, 0.01), 100), ["Same as Friday's $100."]);
});

test("impact percent and signed dollars", () => {
  assert.equal(impactPercent(73.88760379073611), "73.9%");
  assert.equal(impactPercent(1), "1.0%");
  assert.equal(impactPercent(0.35), "0.35%");
  assert.equal(impactPercent(0.1), "0.10%");
  assert.equal(signedUsd(-739096.3923), "−$739,096.39");
  assert.equal(signedUsd(298.229), "+$298.23");
  assert.deepEqual("Price moved since Friday: +$298.23, then −$739,096.39".match(SIGNED_USD), ["+$298.23", "−$739,096.39"]);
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
