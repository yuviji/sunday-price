import assert from "node:assert/strict";
import { test } from "node:test";
import { fileWithoutCandle, parseFixture } from "../src/lib/answer.ts";
import { FRIDAY_FILE, fridayRef, noTradeInWindow, type OnchainFile } from "../src/lib/friday.ts";
import { nextStep, noFridayLine } from "../src/lib/copy.ts";

const env = process.env as Record<string, string | undefined>;

test("test states parse in dev and never in a production build", () => {
  const before = env.NODE_ENV;
  try {
    env.NODE_ENV = "development";
    assert.equal(parseFixture("unavailable"), "unavailable");
    assert.equal(parseFixture("nonsense"), null);
    env.NODE_ENV = "production";
    for (const state of ["unavailable", "cant-sell", "api-error", "stale"]) assert.equal(parseFixture(state), null, state);
  } finally {
    env.NODE_ENV = before;
  }
});

function edited(edit: (file: any) => void): OnchainFile {
  const file = structuredClone(FRIDAY_FILE) as any;
  edit(file);
  return file;
}

test("no trade in the window says so; a reference we couldn't verify says that instead", () => {
  const noCandle = fridayRef("NVDAx", fileWithoutCandle("NVDAx"));
  assert.ok(!noCandle.ok && noTradeInWindow(noCandle.reason), "the test state's removed candle counts as no trade");

  const noVolume = edited((f) => { f.tickers.NVDAx.candle.volume_usd = 0; f.tickers.NVDAx.pass = false; });
  const late = edited((f) => { f.tickers.NVDAx.candle.start_pt = "2026-12-04T13:00:00-08:00"; f.tickers.NVDAx.candle.end_pt = "2026-12-04T13:01:00-08:00"; f.tickers.NVDAx.pass = false; });
  for (const file of [noVolume, late]) {
    const ref = fridayRef("NVDAx", file);
    assert.ok(!ref.ok && noTradeInWindow(ref.reason), !ref.ok ? ref.reason : "");
  }

  const rejected = fridayRef("NVDAx", edited((f) => { f.label = "Friday close"; }));
  const crossCheck = fridayRef("NVDAx", edited((f) => { f.tickers.NVDAx.price_usd_per_ui_share = 1; f.tickers.NVDAx.pass = false; }));
  for (const ref of [rejected, crossCheck]) {
    assert.ok(!ref.ok && !noTradeInWindow(ref.reason), !ref.ok ? ref.reason : "");
  }

  assert.equal(noFridayLine("NVDAx", true), "We found no NVDAx trade on Solana between 12:55 and 1:00 PM PT Friday.");
  assert.equal(noFridayLine("NVDAx", false), "We couldn't verify Friday's price.");
});

test("Can't sell gives a next step that fits the reason", () => {
  // Spec 4b: the next step names the next preset down (no route) or up (zero out).
  assert.equal(nextStep("NO_ROUTES_FOUND", 10_000), "Try $1,000.");
  assert.equal(nextStep("COULD_NOT_FIND_ANY_ROUTE", 1_000), "Try $100.");
  assert.equal(nextStep("NO_ROUTES_FOUND", 100), "Try a smaller amount.");
  assert.equal(nextStep("ZERO_OUT", 1_000), "Try $10,000.");
  assert.equal(nextStep("ZERO_OUT", 100_000), "Try a larger amount.");
  assert.equal(nextStep("TOKEN_NOT_TRADABLE", 1_000), null);
});
