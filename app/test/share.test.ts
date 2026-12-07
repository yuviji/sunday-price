import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CARD_H, CARD_W } from "../src/lib/card.ts";
import { intentUrl, pagePath, cardPath, postText, shareAmount } from "../src/lib/share.ts";
import { shareMetadata } from "../src/lib/share-meta.ts";
import { siteUrl } from "../src/lib/site.ts";

const src = (p: string) => readFileSync(fileURLToPath(new URL(`../src/${p}`, import.meta.url)), "utf8");

// 1:19 PM PT Sunday 6 Dec 2026 is 21:19 UTC.
const SUNDAY = "2026-12-06T21:19:00.000Z";

test("post text: the quote's PT day and time, would sell, never sold or now", () => {
  assert.equal(postText("NVDAx", 1000, SUNDAY), "What Friday's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday.");
  assert.equal(postText("CRCLx", 100, "2026-12-06T23:33:11.000Z"), "What Friday's $100 of CRCLx would sell for at 3:33 PM PT Sunday.");
  assert.equal(postText("AAPLx", 694.91, "2026-12-07T16:05:00.000Z"), "What Friday's $694.91 of AAPLx would sell for at 8:05 AM PT Monday.");
  for (const iso of [SUNDAY, "2026-12-08T01:00:00.000Z", "2026-12-12T08:30:00.000Z"]) {
    const text = postText("TSLAx", 12.5, iso);
    assert.match(text, /\d{1,2}:\d{2} [AP]M PT (Sunday|Monday|Tuesday|Saturday|Friday)\.$/);
    assert.match(text, /would sell/);
    assert.doesNotMatch(text, /\bsold\b|\bnow\b|\bfee|official|close\b|Sunday Price/i);
  }
  assert.ok(postText("NVDAx", 1000, SUNDAY).length < 140);
});

test("the intent link carries the text and the page at the amount, and posts nothing itself", () => {
  const url = new URL(intentUrl(postText("NVDAx", 1000, SUNDAY), `https://x.test${pagePath("NVDAx", 1000)}`));
  assert.equal(url.origin + url.pathname, "https://x.com/intent/post");
  assert.equal(url.searchParams.get("text"), "What Friday's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday.");
  assert.equal(url.searchParams.get("url"), "https://x.test/NVDAx?amount=1000");
  assert.doesNotMatch(url.search, /\+/, "spaces are %20, which X reads the same everywhere");
});

test("share amounts: the page's bounds, cents at most", () => {
  assert.equal(shareAmount(694.9149), 694.91);
  assert.equal(shareAmount(0.4), null);
  assert.equal(shareAmount(1_000_000.01), null);
  assert.equal(shareAmount(1000), 1000);
});

test("og metadata: the card for that name and amount, a large X card, an absolute base", () => {
  const m = shareMetadata("NVDAx", 1000);
  const image = (m.openGraph?.images as { url: string; width: number; height: number }[])[0];
  assert.equal(image.url, "/api/card?ticker=NVDAx&amount=1000");
  assert.deepEqual([image.width, image.height], [CARD_W, CARD_H]);
  assert.equal((m.twitter as { card: string }).card, "summary_large_image");
  assert.equal(cardPath("AAPLx", 12.5), "/api/card?ticker=AAPLx&amount=12.5");
  assert.doesNotMatch(JSON.stringify(m), /Sunday Price|\d+\.\d\d\b/, "no figure in the alt text, which would go stale");
  assert.equal(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "x.vercel.app", VERCEL_URL: "y.vercel.app" }), "https://x.vercel.app");
  assert.equal(siteUrl({ VERCEL_URL: "y.vercel.app" }), "https://y.vercel.app");
  assert.equal(siteUrl({}), "http://localhost:3000");
  assert.equal(siteUrl({ PORT: "3123" }), "http://localhost:3123");
});

test("the name's page, the decide page and the layout wire it up", () => {
  assert.match(src("app/[ticker]/page.tsx"), /export async function generateMetadata[\s\S]*shareMetadata\(ticker,/);
  assert.match(src("app/holdings/[ticker]/page.tsx"), /export async function generateMetadata[\s\S]*shareMetadata\(ticker, amount\)/);
  assert.match(src("app/layout.tsx"), /metadataBase: new URL\(siteUrl\(\)\)/);
  assert.match(src("app/[ticker]/answer-view.tsx"), /<ShareLink /);
  assert.match(src("app/holdings/[ticker]/decide-view.tsx"), /<ShareLink /);
  assert.match(src("app/share-link.tsx"), /Share on X/);
});
