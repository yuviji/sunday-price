import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CARD_H, CARD_W } from "../src/lib/card.ts";
import { fridayDateLabel } from "../src/lib/friday.ts";
import { FRESH_AT_S, atOf, cardPath, freshAt, intentUrl, pagePath, parseAt, postText, shareAmount } from "../src/lib/share.ts";
import { genericMetadata, shareMetadata } from "../src/lib/share-meta.ts";
import { siteUrl } from "../src/lib/site.ts";

const src = (p: string) => readFileSync(fileURLToPath(new URL(`../src/${p}`, import.meta.url)), "utf8");

// 1:19 PM PT Sunday 6 Dec 2026 is 21:19 UTC.
const SUNDAY = "2026-12-06T21:19:00.000Z";

const DEC4 = "Dec 4";

test("post text: both ends dated, would sell, never sold or now", () => {
  assert.equal(postText("NVDAx", 1000, SUNDAY, DEC4), "What Friday Dec 4's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday Dec 6.");
  assert.equal(postText("CRCLx", 100, "2026-12-06T23:33:11.000Z", DEC4), "What Friday Dec 4's $100 of CRCLx would sell for at 3:33 PM PT Sunday Dec 6.");
  assert.equal(postText("AAPLx", 694.91, "2026-12-07T16:05:00.000Z", DEC4), "What Friday Dec 4's $694.91 of AAPLx would sell for at 8:05 AM PT Monday Dec 7.");
  assert.equal(postText("NVDAx", 1000, SUNDAY, null), "What Friday's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday Dec 6.", "no Friday date in the file, no invented one");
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

test("freshAt: a figure only for a valid at no more than 30 minutes old", () => {
  const now = 1796595600_000;
  const s = now / 1000;
  assert.equal(FRESH_AT_S, 1800);
  assert.equal(freshAt(String(s), now), s);
  assert.equal(freshAt(String(s - 1800), now), s - 1800, "the boundary is fresh");
  assert.equal(freshAt(String(s - 1801), now), null, "one second older is not");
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

test("og metadata: the card for that name and amount, a large X card, an absolute base", () => {
  const NOW = 1796595600_000;
  const m = shareMetadata("NVDAx", 1000, String(NOW / 1000 - 60), NOW);
  const image = (m.openGraph?.images as { url: string; width: number; height: number }[])[0];
  assert.equal(image.url, `/api/card?ticker=NVDAx&amount=1000&at=${NOW / 1000 - 60}`);
  assert.deepEqual([image.width, image.height], [CARD_W, CARD_H]);
  assert.equal((m.twitter as { card: string }).card, "summary_large_image");
  assert.equal(cardPath("AAPLx", 12.5), "/api/card?ticker=AAPLx&amount=12.5");
  // Two shares of the same name and amount at two quote times get two image URLs, so X's per-URL cache can't pair a new post with an old figure.
  const first = shareMetadata("NVDAx", 1000, "1796595540", NOW);
  const second = shareMetadata("NVDAx", 1000, "1796595570", NOW);
  const imageOf = (md: typeof m) => (md.openGraph?.images as { url: string }[])[0].url;
  assert.equal(imageOf(first), "/api/card?ticker=NVDAx&amount=1000&at=1796595540");
  assert.notEqual(imageOf(first), imageOf(second));
  assert.equal((first.twitter?.images as { url: string }[])[0].url, imageOf(first));
  assert.equal(first.openGraph?.url, "/NVDAx?amount=1000&at=1796595540");
  assert.equal(first.alternates?.canonical, "/NVDAx?amount=1000", "the canonical page has no quote time");
  // No figure for a bare paste, an old share or a bad `at`: the figure-free card for the name, with no amount in its URL.
  for (const at of [null, undefined, "", "abc", String(NOW / 1000 - FRESH_AT_S - 1), String(NOW / 1000 + 3600)]) {
    const g = shareMetadata("NVDAx", 1000, at, NOW);
    assert.equal(imageOf(g), "/api/card?ticker=NVDAx&generic=1", String(at));
    assert.equal((g.twitter?.images as { url: string }[])[0].url, "/api/card?ticker=NVDAx&generic=1");
    assert.equal(g.alternates?.canonical, "/NVDAx?amount=1000");
    assert.doesNotMatch(JSON.stringify(g), /amount=1000&|\$1,000|1,000/);
  }
  assert.equal(imageOf(shareMetadata("NVDAx", 1000, String(NOW / 1000 - FRESH_AT_S), NOW)), `/api/card?ticker=NVDAx&amount=1000&at=${NOW / 1000 - FRESH_AT_S}`, "exactly 30 minutes old still counts");
  assert.equal(imageOf(genericMetadata()), "/api/card?generic=1");
  assert.doesNotMatch(JSON.stringify(m), /Sunday Price|\d+\.\d\d\b/, "no figure in the alt text, which would go stale");
  assert.equal(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app", VERCEL_URL: "y.vercel.app" }), "https://x.vercel.app");
  assert.equal(siteUrl({ VERCEL_URL: "y.vercel.app" }), "https://y.vercel.app");
  assert.equal(siteUrl({}), "http://localhost:3000");
  assert.equal(siteUrl({ PORT: "3123" }), "http://localhost:3123");
});

test("the name's page, the decide page and the layout wire it up", () => {
  assert.match(src("app/[ticker]/page.tsx"), /export async function generateMetadata[\s\S]*shareMetadata\(ticker,[^;]*one\(q\.at\)/);
  assert.match(src("app/holdings/[ticker]/page.tsx"), /export async function generateMetadata[\s\S]*shareMetadata\(ticker, amount, one\(q\.at\)/);
  assert.match(src("app/layout.tsx"), /metadataBase: new URL\(siteUrl\(\)\)/);
  assert.match(src("app/[ticker]/answer-view.tsx"), /<ShareLink /);
  assert.match(src("app/holdings/[ticker]/decide-view.tsx"), /<ShareLink /);
  assert.match(src("app/share-link.tsx"), /Share on X/);
});

test("Share is hidden while the quote is stale or being refreshed, and appears only on a fresh quote", () => {
  assert.match(src("app/[ticker]/answer-view.tsx"), /quote\.kind === "ok" && !stale && !pending && !reachError[^\n]*\n\s*<ShareLink/);
  assert.match(src("app/holdings/[ticker]/decide-view.tsx"), /\{!stale && holding\.friday\.ok[^\n]*\n\s*<ShareLink/);
  assert.match(src("app/share-link.tsx"), /pagePath\(ticker, amount, atOf\(quotedAt\)\)/);
});
