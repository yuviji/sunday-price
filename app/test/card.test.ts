import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { QuoteView } from "../src/lib/answer.ts";
import {
  CACHE_NONE,
  CACHE_OK,
  CACHE_STATIC,
  CANT_SELL_WORD,
  CARD_H,
  CARD_W,
  CORNER,
  FLOOR_PX,
  NO_QUOTE_WORD,
  SITE_LINES,
  TICKER_HEADLINE,
  type CardInput,
  cardLayout,
  cardSpec,
  genericLayout,
  genericProblems,
  genericSpec,
  layoutProblems,
} from "../src/lib/card.ts";
import { type CardDeps, cardResponse } from "../src/lib/card-response.ts";
import { cardTree, genericTree, renderCardPng } from "../src/lib/card-image.ts";
import { DEFAULT_AMOUNT, MAX_AMOUNT, MIN_AMOUNT, TICKERS, UNAVAILABLE } from "../src/lib/constants.ts";
import { FRIDAY_FILE } from "../src/lib/friday.ts";
import { classifyReply } from "../src/lib/jupiter.ts";
import { usd } from "../src/lib/format.ts";
import { decodePng, inkBox } from "./png.ts";

const AT = "2026-12-06T21:19:00.000Z";
const reply = (status: number, json: unknown) => ({ status, json, text: JSON.stringify(json), error: null, at: AT });
const okQuote = (outUsdc: number): QuoteView =>
  classifyReply(reply(200, { inAmount: "1", outAmount: String(Math.round(outUsdc * 1e6)), priceImpactPct: "0", routePlan: [] }), "h", "NVDAx")!;
const cantSell: QuoteView = classifyReply(reply(400, { error: "No routes found", errorCode: "NO_ROUTES_FOUND" }), "h", "NVDAx")!;
const outage: QuoteView = { kind: "unavailable", detail: "503", quotedAt: AT };
const notSized: QuoteView = { kind: "not_sized", detail: "CoinGecko's price is missing", quotedAt: AT };

const input = (over: Partial<CardInput> = {}): CardInput => ({ ticker: "NVDAx", amount: 1000, fridayOk: true, quote: okQuote(1011.88), ...over });
const BG: [number, number, number] = [0xf3, 0xb2, 0x99];

test("the card's words are the page's: ticker, Friday: $amount, Sell it now:, and the sale figure", () => {
  const spec = cardSpec(input());
  assert.deepEqual([spec.ticker, spec.head, spec.label, spec.big], ["NVDAx", "Friday: $1,000", "Sell it now:", "$1,011.88"]);
  assert.equal(spec.big, usd(1011.88), "whole dollars only when the page prints whole dollars: the figure always has cents");
  assert.equal(cardSpec(input({ amount: 12.5 })).head, "Friday: $12.50");
  assert.equal(cardSpec(input({ amount: 1_000_000 })).head, "Friday: $1,000,000");
});

test("no Friday price: Last close unavailable, Sell $amount now:, and never a Friday number", () => {
  const spec = cardSpec(input({ fridayOk: false, amount: 250 }));
  assert.deepEqual([spec.head, spec.label, spec.big], [UNAVAILABLE, "Sell $250 now:", "$1,011.88"]);
  assert.doesNotMatch(spec.head, /\d/);
});

test("Jupiter no route is Can't sell with no figure; an outage or unsized sale is a no-quote card with no figure", () => {
  const cant = cardSpec(input({ quote: cantSell }));
  assert.equal(cant.big, CANT_SELL_WORD);
  assert.equal(cant.state, "cant-sell");
  for (const quote of [outage, notSized]) {
    const spec = cardSpec(input({ quote }));
    assert.equal(spec.big, NO_QUOTE_WORD);
    assert.equal(spec.state, "no-quote");
    assert.equal(spec.head, "Friday: $1,000", "the Friday amount stays; no number from another minute is added");
    assert.doesNotMatch(spec.big, /\d/);
  }
});

test("cache: a live figure and Jupiter's own no-route answer are short-cached; an outage never", () => {
  assert.equal(cardSpec(input()).cacheControl, CACHE_OK);
  assert.match(CACHE_OK, /s-maxage=60/);
  assert.equal(cardSpec(input({ quote: cantSell })).cacheControl, CACHE_OK);
  assert.equal(cardSpec(input({ quote: outage })).cacheControl, CACHE_NONE);
  assert.equal(cardSpec(input({ quote: notSized })).cacheControl, CACHE_NONE);
});

test("exactly three text elements (a fourth only for a dev TEST stamp), and no day, time, credit or label", () => {
  for (const quote of [okQuote(96.34), cantSell, outage]) {
    const spec = cardSpec(input({ quote }));
    const tree = cardTree(spec);
    const kids = tree.props.children as { props: { children: unknown } }[];
    assert.equal(kids.filter((k) => !JSON.stringify(k).includes('"type":"svg"')).length, 3, "the blocked glyph is the only other child");
    const words = JSON.stringify(tree);
    assert.doesNotMatch(words, /GeckoTerminal|CoinGecko|Jupiter|on-chain|1:00 PM|Quoted|Sunday|Saturday|Regular hours|Sunday Price/i);
  }
  const tested = cardSpec(input({ test: "cant-sell" }));
  assert.equal(tested.stamp, "TEST");
  assert.equal((cardTree(tested).props.children as unknown[]).length, 4);
  assert.equal(cardSpec(input()).stamp, null);
});

test("Can’t sell has the page's blocked glyph and risk ink, clear of X's corner, and is not a text element", () => {
  assert.equal(CANT_SELL_WORD, "Can’t sell");
  const spec = cardSpec(input({ quote: cantSell }));
  const layout = cardLayout(spec);
  assert.ok(layout.glyph && layout.glyph.diameter > 100);
  assert.ok(layout.glyph.ink.bottom <= CORNER.top - 8, "above X's corner");
  assert.ok(layout.big.ink.left >= layout.glyph.ink.right, "the word starts after the glyph");
  assert.deepEqual(layoutProblems(layout), []);
  assert.equal(cardLayout(cardSpec(input())).glyph, null);
  assert.equal(cardLayout(cardSpec(input({ quote: outage }))).glyph, null, "No quote right now is not a verdict");
  const json = JSON.stringify(cardTree(spec));
  assert.match(json, /#7a1408/);
  assert.match(json, /"type":"svg"/);
  assert.equal((cardTree(spec).props.children as unknown[]).length, 4, "three text elements and the glyph");
  assert.doesNotMatch(JSON.stringify(cardTree(cardSpec(input()))), /svg|#7a1408/);
});

const AMOUNTS: [number, number][] = [
  [MIN_AMOUNT, 0.99],
  [100, 96.34],
  [100, 101.31],
  [1000, 1011.88],
  [10_000, 10_120.5],
  [100_000, 99_999.99],
  [MAX_AMOUNT, 1_012_345.67],
  [MAX_AMOUNT, 9_999_999.99],
];

test("layout rules hold at every amount: type floor, margins, nothing in X's corner, no overlap, ink clear of its neighbours", () => {
  for (const ticker of TICKERS) {
    for (const fridayOk of [true, false]) {
      for (const [amount, out] of AMOUNTS) {
        for (const quote of [okQuote(out), cantSell, outage]) {
          const spec = cardSpec({ ticker, amount, fridayOk, quote });
          const layout = cardLayout(spec);
          assert.deepEqual(layoutProblems(layout), [], `${ticker} $${amount} ${fridayOk} ${spec.big}`);
          assert.ok(layout.head.size >= FLOOR_PX && layout.label.size >= FLOOR_PX && layout.big.size >= FLOOR_PX);
        }
      }
    }
  }
  const small = cardLayout(cardSpec(input({ quote: okQuote(10) })));
  const huge = cardLayout(cardSpec(input({ quote: okQuote(9_999_999.99) })));
  assert.ok(small.big.size > huge.big.size && huge.big.size > 100, `${small.big.size} vs ${huge.big.size}`);
});

test("the checker catches a card that breaks the rules", () => {
  const layout = cardLayout(cardSpec(input()));
  assert.ok(layoutProblems({ ...layout, big: { ...layout.big, size: 40 } }).some((p) => /floor/.test(p)));
  assert.ok(layoutProblems({ ...layout, big: { ...layout.big, ink: { ...layout.big.ink, right: 1180 } } }).some((p) => /right margin/.test(p)));
  assert.ok(layoutProblems({ ...layout, big: { ...layout.big, ink: { ...layout.big.ink, bottom: 560 } } }).some((p) => /bottom-left/.test(p)));
  assert.ok(layoutProblems({ ...layout, label: { ...layout.label, ink: { ...layout.label.ink, bottom: layout.big.ink.top + 20 } } }).length > 0);
});

async function pixels(spec: ReturnType<typeof cardSpec>) {
  const png = decodePng(await renderCardPng(spec));
  assert.deepEqual([png.width, png.height], [CARD_W, CARD_H]);
  return png;
}

test("the drawn PNG is 1200 × 628 and its ink sits where the layout says, with the bottom-left fifth empty", async () => {
  for (const [amount, out] of [[100, 96.34], [1000, 1011.88], [10_000, 10_120.5], [MAX_AMOUNT, 1_012_345.67]] as const) {
    for (const fridayOk of [true, false]) {
      const spec = cardSpec(input({ amount, fridayOk, quote: okQuote(out) }));
      const layout = cardLayout(spec);
      const png = await pixels(spec);
      const corner = inkBox(png, BG, { x0: 0, y0: CORNER.top, x1: CORNER.right, y1: CARD_H });
      assert.equal(corner, null, `${spec.big}: ink in X's corner ${JSON.stringify(corner)}`);
      const all = inkBox(png, BG)!;
      assert.ok(all.right <= CARD_W - 64 + 4 && all.left >= 40 && all.bottom <= 588, JSON.stringify(all));
      const big = inkBox(png, BG, { x0: 0, y0: Math.ceil(layout.label.ink.bottom) + 4, x1: CARD_W, y1: CARD_H })!;
      assert.ok(Math.abs(big.top - layout.big.ink.top) <= 3 && Math.abs(big.bottom - layout.big.ink.bottom) <= 3, `${spec.big}: drawn ${big.top}..${big.bottom}, laid out ${layout.big.ink.top}..${layout.big.ink.bottom}`);
      assert.ok(Math.abs(big.right - layout.big.ink.right) <= 6, `${spec.big}: drawn right ${big.right}, laid out ${layout.big.ink.right}`);
      assert.ok(big.right - big.left > 0.8 * (CARD_W - 128) || spec.big.length > 9, "the figure fills the column");
    }
  }
});

test("a no-figure card draws, with the verdict words large and nothing in the corner", async () => {
  for (const quote of [cantSell, outage]) {
    const spec = cardSpec(input({ quote }));
    const png = await pixels(spec);
    assert.equal(inkBox(png, BG, { x0: 0, y0: CORNER.top, x1: CORNER.right, y1: CARD_H }), null);
    const words = inkBox(png, BG, { x0: 0, y0: 215, x1: CARD_W, y1: CARD_H })!;
    assert.ok(words.bottom - words.top > 100, `${spec.big} is drawn large`);
  }
});

// ---------- the route ----------

const quoteDeps = (quote: QuoteView, fridayOk = true): CardDeps => ({
  size: async () => ({ friday: fridayOk ? ({ ok: true } as never) : { ok: false, reason: "x", noTrade: true }, rawIn: "1", sizedBy: "friday", sharesNow: null, quote }),
  render: renderCardPng,
});
const get = (query: string, deps?: CardDeps, nowMs?: number) => cardResponse(new URLSearchParams(query), deps, nowMs);
/** A dated share: `at` five seconds ago, the way Share on X makes one. */
const FRESH = () => `at=${Math.floor(Date.now() / 1000) - 5}`;

test("route: a PNG with the short cache for a figure and for no-route; no-store for an outage", async () => {
  const ok = await get(`ticker=NVDAx&amount=1000&${FRESH()}`, quoteDeps(okQuote(1011.88)));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/png");
  assert.equal(ok.headers.get("cache-control"), CACHE_OK);
  const png = decodePng(new Uint8Array(await ok.arrayBuffer()));
  assert.deepEqual([png.width, png.height], [1200, 628]);
  assert.equal((await get(`ticker=NVDAx&amount=1000&${FRESH()}`, quoteDeps(cantSell))).headers.get("cache-control"), CACHE_OK);
  const down = await get(`ticker=NVDAx&amount=1000&${FRESH()}`, quoteDeps(outage));
  assert.equal(down.status, 200);
  assert.equal(down.headers.get("cache-control"), CACHE_NONE);
});

test("route: with no network at all (this suite) the real engine gives a no-figure card, never cached", async () => {
  const res = await get(`ticker=AAPLx&amount=100&${FRESH()}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), CACHE_NONE);
});

test("route: the engine throwing still gives a no-figure card, never cached", async () => {
  const res = await get(`ticker=NVDAx&amount=100&${FRESH()}`, { size: async () => { throw new Error("boom"); }, render: renderCardPng });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), CACHE_NONE);
});

test("route: inputs are checked like the page's", async () => {
  const deps = quoteDeps(okQuote(100));
  assert.equal((await get(`ticker=DOGEx&amount=100&${FRESH()}`, deps)).status, 404);
  assert.equal((await get(`amount=100&${FRESH()}`, deps)).status, 404);
  const lower = await get(`ticker=nvdax&amount=250&${FRESH()}`, deps);
  assert.equal(lower.status, 308);
  assert.match(lower.headers.get("location") ?? "", /^\/api\/card\?ticker=NVDAx&amount=250&at=\d+$/);
  for (const bad of ["0", "0.5", "1000001", "abc", "-5", "1e3", "12.345"]) {
    const res = await get(`ticker=NVDAx&amount=${bad}&${FRESH()}`, deps);
    assert.equal(res.status, 400, bad);
    assert.equal(res.headers.get("content-type"), "application/json");
  }
  for (const good of ["1", "1,000", "$100", "1000000", "12.50"]) assert.equal((await get(`ticker=NVDAx&amount=${encodeURIComponent(good)}&${FRESH()}`, deps)).status, 200, good);
  assert.equal((await get(`ticker=NVDAx&${FRESH()}`, deps)).status, 200, `an empty amount means $${DEFAULT_AMOUNT}, as on the page`);
});

test("the card and the page quote through the same engine", () => {
  const answer = readFileSync(fileURLToPath(new URL("../src/lib/answer.ts", import.meta.url)), "utf8");
  assert.match(answer, /const \{ friday, rawIn, sizedBy, sharesNow, quote \} = await sizeAndQuote\(/);
  const route = readFileSync(fileURLToPath(new URL("../src/lib/card-response.ts", import.meta.url)), "utf8");
  assert.match(route, /size: sizeAndQuote/);
  assert.ok(FRIDAY_FILE);
});

test("route: bad, future or stale at gives the card with no figure; only a recent dated share draws one", async () => {
  const nowS = Math.floor(Date.now() / 1000);
  let sized = 0;
  const deps: CardDeps = { size: async (...a) => { sized++; return quoteDeps(okQuote(1011.88)).size(...a); }, render: renderCardPng };
  const figure = new Uint8Array(await (await get(`ticker=NVDAx&amount=1000&at=${nowS - 5}`, deps)).arrayBuffer());
  assert.equal(sized, 1);
  const generic = new Uint8Array(await (await get("ticker=NVDAx&generic=1", deps)).arrayBuffer());
  assert.notDeepEqual(generic, figure);
  for (const q of [
    "ticker=NVDAx&amount=1000",
    "ticker=NVDAx",
    `ticker=NVDAx&amount=1000&at=${nowS - 601}`,
    `ticker=NVDAx&amount=1000&at=${nowS + 3600}`,
    "ticker=NVDAx&amount=1000&at=abc",
    "ticker=NVDAx&amount=1000&at=",
    "ticker=NVDAx&amount=abc",
    `ticker=NVDAx&amount=1000&at=${nowS - 5}&generic=1`,
  ]) {
    const res = await get(q, deps);
    assert.equal(res.status, 200, q);
    assert.equal(res.headers.get("cache-control"), CACHE_STATIC, q);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), generic, `${q} draws the generic card`);
  }
  assert.equal(sized, 1, "the generic card never asks for a quote");
  // The 10-minute boundary, with the clock passed in.
  const now = 1796595600_000;
  assert.equal((await get(`ticker=NVDAx&amount=1000&at=${now / 1000 - 600}`, deps, now)).headers.get("cache-control"), CACHE_OK);
  assert.equal((await get(`ticker=NVDAx&amount=1000&at=${now / 1000 - 601}`, deps, now)).headers.get("cache-control"), CACHE_STATIC);
  assert.equal(sized, 2);
});

test("route: the site-wide card needs no name; an unknown name is still a 404", async () => {
  const res = await get("generic=1");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), CACHE_STATIC);
  assert.equal((await get("generic=1&ticker=DOGEx")).status, 404);
  assert.equal((await get("ticker=nvdax&generic=1")).status, 308);
});

// ---------- the figure-free card ----------

test("generic card spec: a mark and a headline, or three lines; no digits, day, time, credit, name or banned words", () => {
  const specs = [...TICKERS.map((t) => genericSpec(t)), genericSpec(null)];
  for (const spec of specs) {
    assert.ok(spec.lines.length <= 3);
    assert.equal(spec.lines.length, spec.ticker ? 2 : 3);
    assert.equal(spec.cacheControl, CACHE_STATIC);
    assert.equal(spec.stamp, null);
    const words = spec.lines.map((l) => l.text).join(" ");
    assert.doesNotMatch(words, /\d|\$|PM|CoinGecko|GeckoTerminal|Jupiter|on-chain|close|official|fee|cost|sold/i);
    assert.doesNotMatch(words, /Sunday Price|Mast|Day Rate/);
    assert.doesNotMatch(words, /Friday|Saturday|Sunday|Monday|weekend/i);
    if (!spec.ticker) assert.ok(spec.lines.every((l) => l.color === "ink"), "the site card is all ink");
    if (spec.ticker) assert.equal(spec.lines[0].text, spec.ticker);
  }
  assert.equal(TICKER_HEADLINE, "See what you’d get selling it.");
  assert.deepEqual([...SITE_LINES], ["What you’d get", "selling your", "tokenized stock."]);
});

test("generic card layout passes the rules for every name and the site card", () => {
  for (const spec of [...TICKERS.map((t) => genericSpec(t)), genericSpec(null)]) {
    const l = genericLayout(spec);
    assert.deepEqual(genericProblems(l), [], spec.ticker ?? "site");
    for (const b of l.lines) assert.ok(b.size >= FLOOR_PX, `${b.text} ${b.size}`);
    assert.equal(l.lines.length, spec.lines.length);
  }
  const l = genericLayout(genericSpec("NVDAx"));
  assert.ok(genericProblems({ lines: [{ ...l.lines[0], size: 40 }, l.lines[1]] }).some((p) => /floor/.test(p)));
});

test("generic card draws as a 1200 × 628 PNG with the corner empty and the ink where the layout says", async () => {
  for (const spec of [genericSpec("NVDAx"), genericSpec("SPYx"), genericSpec(null)]) {
    const layout = genericLayout(spec);
    const png = decodePng(await renderCardPng(spec));
    assert.deepEqual([png.width, png.height], [CARD_W, CARD_H]);
    assert.equal(inkBox(png, BG, { x0: 0, y0: CORNER.top, x1: CORNER.right, y1: CARD_H }), null);
    const all = inkBox(png, BG)!;
    const top = Math.min(...layout.lines.map((b) => b.ink.top));
    const bottom = Math.max(...layout.lines.map((b) => b.ink.bottom));
    assert.ok(Math.abs(all.top - top) <= 3 && Math.abs(all.bottom - bottom) <= 3, `${spec.ticker}: drawn ${all.top}..${all.bottom}, laid out ${top}..${bottom}`);
    assert.ok(all.right <= CARD_W - 64 + 4 && all.left >= 40, JSON.stringify(all));
    const tree = JSON.stringify(genericTree(spec));
    assert.equal((tree.match(/"fontSize"/g) ?? []).length, spec.lines.length, "one text element per line");
  }
});

test("the card route, the page metadata and the layout never pair a figure with an undated link", () => {
  const route = readFileSync(fileURLToPath(new URL("../src/lib/card-response.ts", import.meta.url)), "utf8");
  assert.match(route, /freshAt\(params\.get\("at"\), nowMs\) === null\) return drawGeneric/);
});
