import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CARD_H, CARD_W } from "../src/lib/card.ts";
import { fridayDateLabel } from "../src/lib/friday.ts";
import { FRESH_AT_S, atOf, cardPath, freshAt, intentUrl, pagePath, parseAt, postText, shareAmount } from "../src/lib/share.ts";
import { genericMetadata, shareAlt, shareMetadata } from "../src/lib/share-meta.ts";
import { signShare } from "../src/lib/share-sign.ts";
import { siteUrl } from "../src/lib/site.ts";

const src = (p: string) => readFileSync(fileURLToPath(new URL(`../src/${p}`, import.meta.url)), "utf8");

// 1:19 PM PT Sunday 6 Dec 2026 is 21:19 UTC.
const SUNDAY = "2026-12-06T21:19:00.000Z";

const DEC4 = "Dec 4";

test("post text: both ends dated, would sell, never sold or now", () => {
  assert.equal(postText("NVDAx", 1000, SUNDAY, DEC4), "What Friday Dec 4's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday Dec 6.");
  assert.equal(postText("CRCLx", 100, "2026-12-06T23:33:11.000Z", DEC4), "What Friday Dec 4's $100 of CRCLx would sell for at 3:33 PM PT Sunday Dec 6.");
  assert.equal(postText("AAPLx", 694.91, "2026-12-07T16:05:00.000Z", DEC4), "What Friday Dec 4's $694.91 of AAPLx would sell for at 8:05 AM PT Monday Dec 7.");
  assert.equal(postText("NVDAx", 1000, SUNDAY, null), "What the reference day's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday Dec 6.", "no Friday date in the file, no invented one");
  for (const iso of [SUNDAY, "2026-12-08T01:00:00.000Z", "2026-12-12T08:30:00.000Z"]) {
    const text = postText("TSLAx", 12.5, iso, DEC4);
    assert.match(text, /\d{1,2}:\d{2} [AP]M PT (Sunday|Monday|Tuesday|Saturday|Friday) [A-Z][a-z]{2} \d{1,2}\.$/);
    assert.match(text, /would sell/);
    assert.doesNotMatch(text, /\bsold\b|\bnow\b|\bfee|official|close\b|Sunday Price/i);
  }
  assert.ok(postText("NVDAx", 1000, SUNDAY, DEC4).length < 140);
});

test("the Friday date comes from the reference file", () => {
  assert.equal(fridayDateLabel({ close_date: "2026-12-11" }), "Dec 11");
  assert.equal(fridayDateLabel({ close_date: "2027-01-08" }), "Jan 8");
  assert.equal(fridayDateLabel({}), null);
  assert.equal(fridayDateLabel({ close_date: "soon" }), null);
  assert.equal(fridayDateLabel(), "Dec 4", "the committed v1 file");
});

test("the intent link carries the text and the page at the amount and quote time, and posts nothing itself", () => {
  const at = atOf(SUNDAY);
  assert.equal(at, 1796591940);
  const url = new URL(intentUrl(postText("NVDAx", 1000, SUNDAY, DEC4), `https://x.test${pagePath("NVDAx", 1000, at)}`));
  assert.equal(url.origin + url.pathname, "https://x.com/intent/post");
  assert.equal(url.searchParams.get("text"), "What Friday Dec 4's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday Dec 6.");
  assert.equal(url.searchParams.get("url"), "https://x.test/NVDAx?amount=1000&at=1796591940");
  assert.doesNotMatch(url.search, /\+/, "spaces are %20, which X reads the same everywhere");
  assert.equal(atOf("not a time"), null);
});

test("at: whole unix seconds, at most two minutes ahead; anything else is ignored", () => {
  const now = Date.parse(SUNDAY);
  assert.equal(parseAt("1796591940", now), 1796591940);
  assert.equal(parseAt(String(now / 1000 + 119), now), now / 1000 + 119, "a little clock drift is fine");
  assert.equal(parseAt(String(now / 1000 + 121), now), null, "in the future");
  assert.equal(parseAt(String(now / 1000 + 86_400), now), null);
  for (const bad of [undefined, null, "", "abc", "1796591940.5", "-5", "1e9", "0x6b3f", "12", "179659194000", " 1796591940"]) assert.equal(parseAt(bad as never, now), null, String(bad));
  assert.equal(pagePath("NVDAx", 1000), "/NVDAx?amount=1000");
  assert.equal(pagePath("NVDAx", 1000, null), "/NVDAx?amount=1000");
});

test("freshAt: a figure only for a valid at no more than 10 minutes old", () => {
  const now = 1796595600_000;
  const s = now / 1000;
  assert.equal(FRESH_AT_S, 600);
  assert.equal(freshAt(String(s), now), s);
  assert.equal(freshAt(String(s - 600), now), s - 600, "the boundary is fresh");
  assert.equal(freshAt(String(s - 601), now), null, "one second older is not");
  assert.equal(freshAt(String(s + 119), now), s + 119, "a little clock drift is fine");
  assert.equal(freshAt(String(s + 121), now), null, "a future at");
  for (const bad of [null, undefined, "", "abc", "-5", "1e9", "1796591940.5"]) assert.equal(freshAt(bad as never, now), null, String(bad));
});

test("share amounts: the page's bounds, cents at most", () => {
  assert.equal(shareAmount(694.9149), 694.91);
  assert.equal(shareAmount(0.4), null);
  assert.equal(shareAmount(1_000_000.01), null);
  assert.equal(shareAmount(1000), 1000);
});

process.env.SHARE_HMAC_SECRET = "test-secret-test-secret-test-secret-0123";

test("og metadata: a signed link gets the card for that name, amount and figure; a large X card; an absolute base", () => {
  const NOW = 1796595600_000;
  const at = NOW / 1000 - 60;
  const sig = signShare("NVDAx", 1000, 1011.88, at)!;
  assert.deepEqual([sig.at, sig.f], [at, 101188]);
  const m = shareMetadata("NVDAx", 1000, String(at), String(sig.f), sig.s, NOW);
  const image = (m.openGraph?.images as { url: string; width: number; height: number }[])[0];
  assert.equal(image.url, `/api/card?ticker=NVDAx&amount=1000&at=${at}&f=101188&s=${sig.s}`);
  assert.deepEqual([image.width, image.height], [CARD_W, CARD_H]);
  assert.equal((m.twitter as { card: string }).card, "summary_large_image");
  assert.equal(cardPath("AAPLx", 12.5), "/api/card?ticker=AAPLx&amount=12.5");
  const imageOf = (md: typeof m) => (md.openGraph?.images as { url: string }[])[0].url;
  assert.equal((m.twitter?.images as { url: string }[])[0].url, imageOf(m));
  assert.equal(m.openGraph?.url, `/NVDAx?amount=1000&at=${at}&f=101188&s=${sig.s}`);
  assert.equal(m.alternates?.canonical, "/NVDAx?amount=1000", "the canonical page has no quote time or figure");
  // Alt text: dated at both ends, "would sell", never "sold" or an undated "now", same words as the post.
  const alt = (m.openGraph?.images as { alt: string }[])[0].alt;
  assert.equal(alt, shareAlt("NVDAx", 1000, 101188, at, fridayDateLabel()));
  assert.match(alt, /^Friday Dec 4's \$1,000 of NVDAx would sell for \$1,011\.88 at \d{1,2}:\d{2} [AP]M PT \w+day [A-Z][a-z]{2} \d{1,2}\.$/);
  assert.doesNotMatch(alt, /\bsold\b|\bnow\b|sells/);
  assert.equal(shareAlt("NVDAx", 1000, 98618, 1796591940), "Friday Dec 4's $1,000 of NVDAx would sell for $986.18 at 1:19 PM PT Sunday Dec 6.");
  assert.equal(shareAlt("NVDAx", 1000, 98618, 1796591940, null), "The reference day's $1,000 of NVDAx would sell for $986.18 at 1:19 PM PT Sunday Dec 6.");
  const generic = (genericMetadata("NVDAx").openGraph?.images as { alt: string }[])[0].alt;
  assert.equal(generic, "What NVDAx sells for this weekend", "the figure-free card's alt is unchanged and carries no figure");
  // No figure for a bare paste, an unsigned or forged link, an old share or a bad `at`: the figure-free card, with no amount in its URL.
  const f = String(sig.f);
  const cases: [string, string | null, string | null, string | null][] = [
    ["bare", null, null, null],
    ["unsigned", String(at), null, null],
    ["no f", String(at), null, sig.s],
    ["no s", String(at), f, null],
    ["1 cent more", String(at), String(sig.f + 1), sig.s],
    ["other at", String(at - 1), f, sig.s],
    ["bad at", "abc", f, sig.s],
    ["old", String(NOW / 1000 - FRESH_AT_S - 1), f, sig.s],
    ["future", String(NOW / 1000 + 3600), f, sig.s],
    ["junk sig", String(at), f, "x".repeat(43)],
  ];
  for (const [name, a, ff, s] of cases) {
    const g = shareMetadata("NVDAx", 1000, a, ff, s, NOW);
    assert.equal(imageOf(g), "/api/card?ticker=NVDAx&generic=1", name);
    assert.equal(g.alternates?.canonical, "/NVDAx?amount=1000");
    assert.doesNotMatch(JSON.stringify(g), /amount=1000&|\$1,000|1,000/, name);
  }
  assert.equal(imageOf(shareMetadata("NVDAx", 999, String(at), f, sig.s, NOW)), "/api/card?ticker=NVDAx&generic=1", "another amount");
  assert.equal(imageOf(shareMetadata("SPYx", 1000, String(at), f, sig.s, NOW)), "/api/card?ticker=SPYx&generic=1", "another name");
  const edge = signShare("NVDAx", 1000, 1011.88, NOW / 1000 - FRESH_AT_S)!;
  assert.match(imageOf(shareMetadata("NVDAx", 1000, String(edge.at), String(edge.f), edge.s, NOW)), /&f=101188&s=/, "exactly 10 minutes old still counts");
  assert.equal(imageOf(genericMetadata()), "/api/card?generic=1");
  assert.doesNotMatch(JSON.stringify(m), /Sunday Price/);
  assert.equal(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app", VERCEL_URL: "y.vercel.app" }), "https://x.vercel.app");
  assert.equal(siteUrl({ VERCEL_URL: "y.vercel.app" }), "https://y.vercel.app");
  assert.equal(siteUrl({}), "http://localhost:3000");
  assert.equal(siteUrl({ PORT: "3123" }), "http://localhost:3123");
});

test("share links: the signature rides along with amount and at", () => {
  assert.equal(pagePath("NVDAx", 1000, 1796591940, { f: 101188, s: "abc" }), "/NVDAx?amount=1000&at=1796591940&f=101188&s=abc");
  assert.equal(pagePath("NVDAx", 1000, null, { f: 101188, s: "abc" }), "/NVDAx?amount=1000", "no time, no signature");
  assert.equal(pagePath("NVDAx", 1000, 1796591940), "/NVDAx?amount=1000&at=1796591940", "no secret: a link that yields the generic card");
});

test("the name's page, the decide page and the layout wire it up", () => {
  assert.match(src("app/[ticker]/page.tsx"), /export async function generateMetadata[\s\S]*shareMetadata\(ticker,[^;]*one\(q\.at\), one\(q\.f\), one\(q\.s\)/);
  assert.match(src("app/holdings/[ticker]/page.tsx"), /export async function generateMetadata[\s\S]*shareMetadata\(ticker, amount, one\(q\.at\), one\(q\.f\), one\(q\.s\)/);
  assert.match(src("app/layout.tsx"), /metadataBase: new URL\(siteUrl\(\)\)/);
  assert.match(src("app/[ticker]/answer-view.tsx"), /<ShareLink /);
  assert.match(src("app/holdings/[ticker]/decide-view.tsx"), /<ShareLink /);
  assert.match(src("app/share-link.tsx"), />\s*Share\s*</);
});

test("Share is hidden while the quote is stale or being refreshed, and appears only on a fresh quote", () => {
  assert.match(src("app/[ticker]/answer-view.tsx"), /quote\.kind === "ok" && !stale && !pending && !reachError[^\n]*\n\s*<ShareLink/);
  assert.match(src("app/holdings/[ticker]/decide-view.tsx"), /!stale && holding\.friday\.ok[^\n]*\n[^\n]*\n\s*<ShareLink/);
  assert.match(src("app/share-link.tsx"), /pagePath\(ticker, amount, atOf\(quotedAt\), sig\)/);
});
