import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResult } from "../src/lib/http.ts";
import { classifyReply, quoteUrl, sellQuote } from "../src/lib/jupiter.ts";

const AT = "2026-12-06T04:25:59.000Z";
const reply = (status: number | null, json: unknown, error: string | null = null): HttpResult => ({
  status, json, text: json ? JSON.stringify(json) : "", error, at: AT,
});
// Shapes of real Jupiter replies seen on Sat Dec 5 2026.
const OK = { inAmount: "71749708", outAmount: "96783725", priceImpactPct: "0.0001093552902095680147172443", contextSlot: 478046092,
  routePlan: [{ swapInfo: { ammKey: "8hotzuT21Lj9ekjHV7GBBxp8NaaCDk5MVx7d7GmKdc17", label: "GoonFi V2" }, percent: 100 }] };
const HUGE = { ...OK, inAmount: "71749708000000", outAmount: "93233302599", priceImpactPct: "0.999036789428758429272244287" };
const NO_ROUTE = { error: "No routes found", errorCode: "NO_ROUTES_FOUND" };
const PARSE = { error: "Query parameter amount cannot be parsed: ParseIntError { kind: PosOverflow }" };

test("a quote becomes dollars: outAmount / 10^6", () => {
  const q = classifyReply(reply(200, OK), "https://lite-api.jup.ag", "NVDAx");
  assert.equal(q?.kind, "ok");
  if (q?.kind !== "ok") return;
  assert.equal(q.outUsdc, 96.783725);
  assert.equal(q.route[0].label, "GoonFi V2");
  assert.equal(q.quotedAt, AT);
  assert.ok(Math.abs((q.priceImpactPct ?? 0) - 0.01093552902095680147172443) < 1e-12);
});

test("a huge price impact is still a sale with dollars, never Can't sell", () => {
  const q = classifyReply(reply(200, HUGE), "https://lite-api.jup.ag", "NVDAx");
  assert.equal(q?.kind, "ok");
  if (q?.kind === "ok") assert.equal(q.outUsdc, 93233.302599);
});

test("no route is Can't sell, with the reason in plain words", () => {
  const q = classifyReply(reply(400, NO_ROUTE), "https://lite-api.jup.ag", "NVDAx");
  assert.equal(q?.kind, "cant_sell");
  if (q?.kind === "cant_sell") {
    assert.equal(q.code, "NO_ROUTES_FOUND");
    assert.match(q.reason, /no way to sell/);
    assert.match(q.reason, /NVDAx/);
  }
  assert.equal(classifyReply(reply(400, { error: "Could not find any route" }), "h", "X")?.kind, "cant_sell");
});

test("a token Jupiter refuses to trade is Can't sell", () => {
  assert.equal(classifyReply(reply(400, { error: "Token not tradable", errorCode: "TOKEN_NOT_TRADABLE" }), "h", "X")?.kind, "cant_sell");
});

test("a quote that pays nothing is Can't sell", () => {
  assert.equal(classifyReply(reply(200, { ...OK, outAmount: "0" }), "h", "X")?.kind, "cant_sell");
});

test("any other 400 is an API problem, not Can't sell", () => {
  assert.equal(classifyReply(reply(400, PARSE), "h", "X")?.kind, "unavailable");
});

test("429, 5xx, timeouts and odd bodies mean ask the next host", () => {
  assert.equal(classifyReply(reply(429, { error: "Too many requests" }), "h", "X"), null);
  assert.equal(classifyReply(reply(503, null), "h", "X"), null);
  assert.equal(classifyReply(reply(500, { error: "x" }), "h", "X"), null);
  assert.equal(classifyReply(reply(null, null, "timed out after 6s"), "h", "X"), null);
  assert.equal(classifyReply(reply(200, { nope: true }), "h", "X"), null);
  assert.equal(classifyReply(reply(401, { error: "Unauthorized" }), "h", "X"), null);
});

test("both hosts down is 'unavailable', never Can't sell", async () => {
  const urls: string[] = [];
  const q = await sellQuote("MINT", 100n, "NVDAx", async (u) => { urls.push(u); return urls.length === 1 ? reply(503, null) : reply(null, null, "timed out after 6s"); });
  assert.equal(q.kind, "unavailable");
  assert.equal(urls.length, 2);
  if (q.kind === "unavailable") assert.match(q.detail, /HTTP 503.*timed out/);
});

test("the second host answers when the first is down", async () => {
  let n = 0;
  const q = await sellQuote("MINT", 100n, "NVDAx", async () => (++n === 1 ? reply(429, null) : reply(200, OK)));
  assert.equal(q.kind, "ok");
});

test("a 400 from the first host is Jupiter's answer: the second host is not asked", async () => {
  let n = 0;
  const q = await sellQuote("MINT", 100n, "NVDAx", async () => { n++; return reply(400, NO_ROUTE); });
  assert.equal(q.kind, "cant_sell");
  assert.equal(n, 1);
});

test("the quote URL is capture.py's call: USDC out, slippageBps 50, exact raw amount", () => {
  const url = new URL(quoteUrl("https://lite-api.jup.ag", "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", 71749708n));
  assert.equal(url.pathname, "/swap/v1/quote");
  assert.equal(url.searchParams.get("outputMint"), "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  assert.equal(url.searchParams.get("amount"), "71749708");
  assert.equal(url.searchParams.get("slippageBps"), "50");
});
