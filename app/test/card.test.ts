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
  signedCache,
  cardSpec,
  genericLayout,
  genericProblems,
  genericSpec,
  layoutProblems,
} from "../src/lib/card.ts";
import { type CardDeps, cardResponse } from "../src/lib/card-response.ts";
import { cardTree, genericTree, renderCardPng } from "../src/lib/card-image.ts";
import { DEFAULT_AMOUNT, MAX_AMOUNT, MIN_AMOUNT, TICKERS, type Ticker, UNAVAILABLE } from "../src/lib/constants.ts";
import { FRIDAY_FILE } from "../src/lib/friday.ts";
import { classifyReply } from "../src/lib/jupiter.ts";
import { usd } from "../src/lib/format.ts";
import { signShare } from "../src/lib/share-sign.ts";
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

test("the card's words are the page's: ticker, Friday: $amount, sells for, and the sale figure", () => {
  const spec = cardSpec(input());
  assert.deepEqual([spec.ticker, spec.head, spec.label, spec.big], ["NVDAx", "Friday: $1,000", "sells for", "$1,011.88"]);
  assert.equal(spec.big, usd(1011.88), "whole dollars only when the page prints whole dollars: the figure always has cents");
  assert.equal(cardSpec(input({ amount: 12.5 })).head, "Friday: $12.50");
  assert.equal(cardSpec(input({ amount: 1_000_000 })).head, "Friday: $1,000,000");
});

test("no Friday price: Last close unavailable, $amount sells for, and never a Friday number", () => {
  const spec = cardSpec(input({ fridayOk: false, amount: 250 }));
  assert.deepEqual([spec.head, spec.label, spec.big], [UNAVAILABLE, "$250 sells for", "$1,011.88"]);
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

process.env.SHARE_HMAC_SECRET = "test-secret-test-secret-test-secret-0123";
/** The drawing, counted: the route must never need anything else. */
const drawn: string[] = [];
const deps: CardDeps = { render: async (spec) => { drawn.push("big" in spec ? spec.big : "generic"); return renderCardPng(spec); } };
const get = (query: string, d: CardDeps = deps, nowMs?: number) => cardResponse(new URLSearchParams(query), d, nowMs);
const nowS = () => Math.floor(Date.now() / 1000);
/** A dated, signed share: what Share on X makes from a figure the server quoted. */
const signed = (ticker: Ticker, amount: number, outUsdc: number, at = nowS() - 5) => {
  const sig = signShare(ticker, amount, outUsdc, at)!;
  return { at, f: sig.f, s: sig.s, query: `ticker=${ticker}&amount=${amount}&at=${at}&f=${sig.f}&s=${sig.s}` };
};
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(b);
const bytes = async (res: Response) => new Uint8Array(await res.arrayBuffer());

test("route: a signed, fresh link draws exactly the signed figure, cached only until its window closes", async () => {
  const link = signed("NVDAx", 1000, 1011.88);
  const res = await get(link.query);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/png");
  assert.match(res.headers.get("cache-control") ?? "", /^public, max-age=\d{1,3}, s-maxage=\d{1,3}$/);
  assert.doesNotMatch(res.headers.get("cache-control") ?? "", /immutable|31536000/);
  assert.deepEqual(drawn.at(-1), "$1,011.88");
  const first = await bytes(res);
  const png = decodePng(first);
  assert.deepEqual([png.width, png.height], [1200, 628]);
  assert.ok(same(await bytes(await get(link.query)), first), "same URL, same card");
  assert.ok(!same(await bytes(await get(signed("NVDAx", 1000, 1011.89).query)), first), "one cent more draws a different card");
});

test("route: unsigned, forged, stale or future links get the figure-free card, short of any quote", async () => {
  const link = signed("NVDAx", 1000, 1011.88);
  const genericOf = async (ticker: string) => bytes(await get(`ticker=${ticker}&generic=1`));
  const generic = await genericOf("NVDAx");
  const spyGeneric = await genericOf("SPYx");
  const before = drawn.length;
  const bad = [
    `ticker=NVDAx&amount=1000&at=${link.at}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&f=${link.f}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&s=${link.s}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&f=${link.f + 1}&s=${link.s}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&f=${link.f - 1}&s=${link.s}`,
    `ticker=NVDAx&amount=1001&at=${link.at}&f=${link.f}&s=${link.s}`,
    `ticker=NVDAx&amount=1000&at=${link.at + 1}&f=${link.f}&s=${link.s}`,
    `ticker=SPYx&amount=1000&at=${link.at}&f=${link.f}&s=${link.s}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&f=${link.f}&s=${link.s.slice(0, -1)}${link.s.endsWith("A") ? "B" : "A"}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&f=0${link.f}&s=${link.s}`,
    `ticker=NVDAx&amount=1000&at=${link.at}&f=${link.f}&s=${link.s}&generic=1`,
    `ticker=NVDAx&amount=abc&at=${link.at}&f=${link.f}&s=${link.s}`,
    "ticker=NVDAx&amount=1000",
    "ticker=NVDAx",
  ];
  for (const q of bad) {
    const res = await get(q);
    assert.equal(res.status, 200, q);
    assert.equal(res.headers.get("cache-control"), CACHE_STATIC, q);
    assert.ok(same(await bytes(res), q.startsWith("ticker=SPYx") ? spyGeneric : generic), `${q} draws the generic card`);
  }
  // Stale and future: a valid signature does not outlive the freshness window.
  const old = signed("NVDAx", 1000, 1011.88, nowS() - 601);
  const future = signed("NVDAx", 1000, 1011.88, nowS() + 3600);
  for (const l of [old, future]) assert.ok(same(await bytes(await get(l.query)), generic), l.query);
  assert.equal(drawn.slice(before).filter((b) => /\d/.test(b)).length, 0, "no figure drawn for any of them");
  // The 10-minute boundary, with the clock passed in.
  const now = 1796595600_000;
  const edge = signed("NVDAx", 1000, 1011.88, now / 1000 - 600);
  const over = signed("NVDAx", 1000, 1011.88, now / 1000 - 601);
  assert.equal((await get(edge.query, deps, now)).headers.get("cache-control"), "public, max-age=1, s-maxage=1", "the last second of the window");
  const young = signed("NVDAx", 1000, 1011.88, now / 1000 - 5);
  assert.equal((await get(young.query, deps, now)).headers.get("cache-control"), "public, max-age=595, s-maxage=595", "a cached figure dies when the window does");
  assert.equal(signedCache(0), "public, max-age=1, s-maxage=1");
  assert.equal(signedCache(-30), "public, max-age=1, s-maxage=1");
  assert.equal(signedCache(412.9), "public, max-age=412, s-maxage=412");
  assert.equal((await get(over.query, deps, now)).headers.get("cache-control"), CACHE_STATIC);
});

test("route: without the secret, or with another one, a signed link draws no figure", async () => {
  const link = signed("NVDAx", 1000, 1011.88);
  const generic = await bytes(await get("ticker=NVDAx&generic=1"));
  const secret = process.env.SHARE_HMAC_SECRET;
  try {
    process.env.SHARE_HMAC_SECRET = "another-secret-another-secret-another-1";
    assert.ok(same(await bytes(await get(link.query)), generic));
    delete process.env.SHARE_HMAC_SECRET;
    assert.ok(same(await bytes(await get(link.query)), generic));
    assert.equal(signShare("NVDAx", 1000, 1011.88, link.at), null, "and nothing is signed");
  } finally {
    process.env.SHARE_HMAC_SECRET = secret;
  }
});

test("route: the other states never ride a signature: no figure means no signed link, so Last close unavailable, Can't sell and No quote are never drawn from a link", async () => {
  // The server signs only a figure (answer.ts: friday ok, quote ok). A zero or missing figure signs to null.
  assert.equal(signShare("NVDAx", 1000, 0, nowS()), null);
  assert.equal(signShare("NVDAx", 1000, 1011.88, null), null);
  // A hand-made f=0 or non-integer f fails before any check.
  const link = signed("NVDAx", 1000, 1011.88);
  for (const f of ["0", "-5", "1011.88", "1e5", "NaN", ""]) {
    const res = await get(`ticker=NVDAx&amount=1000&at=${link.at}&f=${f}&s=${link.s}`);
    assert.equal(res.headers.get("cache-control"), CACHE_STATIC, f);
  }
  const answer = readFileSync(fileURLToPath(new URL("../src/lib/answer.ts", import.meta.url)), "utf8");
  assert.match(answer, /share: friday\.ok && quote\.kind === "ok" && shareAmount/);
});

test("route: inputs are checked like the page's", async () => {
  assert.equal((await get(`ticker=DOGEx&amount=100&at=${nowS()}`)).status, 404);
  assert.equal((await get(`amount=100&at=${nowS()}`)).status, 404);
  const link = signed("NVDAx", 250, 250.5);
  const lower = await get(link.query.replace("NVDAx", "nvdax"));
  assert.equal(lower.status, 308);
  assert.match(lower.headers.get("location") ?? "", /^\/api\/card\?ticker=NVDAx&amount=250&at=\d+&f=25050&s=[\w-]{43}$/);
  for (const bad of ["0", "0.5", "1000001", "abc", "-5", "1e3", "12.345"]) {
    const res = await get(`ticker=NVDAx&amount=${bad}&at=${link.at}&f=${link.f}&s=${link.s}`);
    assert.equal(res.headers.get("cache-control"), CACHE_STATIC, bad);
  }
  for (const [amount, text] of [[1, "1"], [1000, "1,000"], [12.5, "12.50"], [1000000, "1000000"]] as const) {
    const l = signed("NVDAx", amount, 5);
    const res = await get(l.query.replace(`amount=${amount}`, `amount=${encodeURIComponent(text)}`));
    assert.match(res.headers.get("cache-control") ?? "", /^public, max-age=\d+, s-maxage=\d+$/, text);
  }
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
    // "Wall Street is closed." (spec 4a) is allowed; "close" as a price ("last close", "closing") is not.
    assert.doesNotMatch(words, /\d|\$|PM|CoinGecko|GeckoTerminal|Jupiter|on-chain|\bclose\b|closing|official|fee|cost|sold/i);
    assert.doesNotMatch(words, /Sunday Price|Mast|Day Rate/);
    // Spec 4a: "this weekend" is relative, so the undated card may say it; it still names no day.
    assert.doesNotMatch(words, /Friday|Saturday|Sunday|Monday/i);
    if (!spec.ticker) assert.ok(spec.lines.every((l) => l.color === "ink"), "the site card is all ink");
    if (spec.ticker) assert.equal(spec.lines[0].text, spec.ticker);
  }
  assert.equal(TICKER_HEADLINE, "What it sells for this weekend.");
  assert.deepEqual([...SITE_LINES], ["Wall Street", "is closed.", "Your stock isn’t."]);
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

test("the card route draws a figure only from a verified signature, and never calls Jupiter or the answer engine", () => {
  const route = readFileSync(fileURLToPath(new URL("../src/lib/card-response.ts", import.meta.url)), "utf8");
  assert.match(route, /verifyShare\(raw, checked\.amount, params\.get\("f"\), at, params\.get\("s"\)\)/);
  assert.match(route, /if \(at === null \|\| cents === null \|\| !checked\.ok\) return drawGeneric/);
  assert.doesNotMatch(route, /sizeAndQuote|answer\.ts|jupiter\.ts|fetch\(/);
});
