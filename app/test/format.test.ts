import assert from "node:assert/strict";
import { test } from "node:test";
import { coingeckoRequest } from "../src/lib/coingecko.ts";
import { parseAmount, ptTime, quotedLine, shortAddress, usd, usdAmount, usdCompact } from "../src/lib/format.ts";
import { checkAmount } from "../src/lib/request.ts";
import { calendarRegularHoursOpen } from "../src/lib/session.ts";
import { multiplierNow, rawForShares } from "../src/lib/solana.ts";
import { isStale } from "../src/lib/stale.ts";

test("quote stamp is the card's wording in Pacific time", () => {
  assert.equal(quotedLine("2026-12-06T21:04:30Z"), "Quoted Sunday 1:04 PM PT");
  assert.equal(quotedLine("2026-12-06T04:31:00Z"), "Quoted Saturday 8:31 PM PT");
  assert.equal(quotedLine("2026-12-06T15:30:00Z"), "Quoted Sunday 7:30 AM PT");
  assert.equal(ptTime("2026-12-04T12:56:00-08:00"), "12:56 PM PT");
});

test("stale after 2 minutes, not before", () => {
  const at = "2026-12-06T21:00:00.000Z";
  const t = Date.parse(at);
  assert.equal(isStale(at, t + 119_000), false);
  assert.equal(isStale(at, t + 120_000), false);
  assert.equal(isStale(at, t + 120_001), true);
  assert.equal(isStale("not a time", t), true);
});

test("money formatting", () => {
  assert.equal(usd(96.783725), "$96.78");
  assert.equal(usd(1001.6564), "$1,001.66");
  assert.equal(usdAmount(100), "$100");
  assert.equal(usdAmount(1000), "$1,000");
  assert.equal(usdAmount(12.5), "$12.50");
  assert.equal(usdCompact(2258590.4461), "$2.26M");
  assert.equal(usdCompact(441000), "$441K");
  assert.equal(shortAddress("49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6"), "49iM…yyw6");
});

test("amount box: default $1,000, dollars and cents, limits", () => {
  assert.deepEqual(checkAmount(""), { ok: true, amount: 1000 });
  assert.deepEqual(checkAmount(null), { ok: true, amount: 1000 });
  assert.deepEqual(checkAmount("$1,000"), { ok: true, amount: 1000 });
  assert.deepEqual(checkAmount("250.50"), { ok: true, amount: 250.5 });
  assert.equal(checkAmount("0").ok, false);
  assert.equal(checkAmount("0.5").ok, false);
  assert.equal(checkAmount("1000001").ok, false);
  assert.equal(checkAmount("12.345").ok, false);
  assert.equal(checkAmount("-5").ok, false);
  assert.equal(checkAmount("abc").ok, false);
  assert.equal(parseAmount("1e5"), null);
});

test("NYSE calendar fallback", () => {
  const at = (iso: string) => calendarRegularHoursOpen(new Date(iso));
  assert.equal(at("2026-12-06T13:00:00-08:00"), false, "Sunday");
  assert.equal(at("2026-12-05T12:00:00-05:00"), false, "Saturday");
  assert.equal(at("2026-12-07T09:29:00-05:00"), false, "Monday before the open");
  assert.equal(at("2026-12-07T09:30:00-05:00"), true, "Monday open");
  assert.equal(at("2026-12-07T15:59:00-05:00"), true);
  assert.equal(at("2026-12-07T16:00:00-05:00"), false, "Monday after the close");
  assert.equal(at("2026-12-24T12:59:00-05:00"), true, "Christmas Eve before the early close");
  assert.equal(at("2026-12-24T13:00:00-05:00"), false, "Christmas Eve early close");
  assert.equal(at("2026-12-25T11:00:00-05:00"), false, "Christmas");
  assert.equal(at("2027-01-01T11:00:00-05:00"), false, "New Year");
});

test("scaledUiAmount multiplier in force, as capture.py scaled_ui_amount", () => {
  const info = { decimals: 8, extensions: [{ extension: "scaledUiAmountConfig", state: { multiplier: "1.0", newMultiplier: "1.0028200945446666", newMultiplierEffectiveTimestamp: "1796175000" } }] };
  assert.equal(multiplierNow(info, 1796175000), 1.0028200945446666);
  assert.equal(multiplierNow(info, 1796174999), 1);
  assert.equal(multiplierNow({ decimals: 8, extensions: [{ extension: "tokenMetadata" }] }), 1);
  assert.equal(multiplierNow({ decimals: 8 }), null);
  assert.equal(rawForShares(0.5, 1.0028200945446666, 8), BigInt(Math.floor((0.5 / 1.0028200945446666) * 1e8)));
});

test("CoinGecko works keyless; a key picks the pro or demo host and header", () => {
  assert.deepEqual(coingeckoRequest("/x", {}), { url: "https://api.coingecko.com/api/v3/x", headers: {} });
  assert.deepEqual(coingeckoRequest("/x", { COINGECKO_API_KEY: "k" }), { url: "https://pro-api.coingecko.com/api/v3/x", headers: { "x-cg-pro-api-key": "k" } });
  assert.deepEqual(coingeckoRequest("/x", { COINGECKO_API_KEY: "k", COINGECKO_API_PLAN: "demo" }), { url: "https://api.coingecko.com/api/v3/x", headers: { "x-cg-demo-api-key": "k" } });
});
