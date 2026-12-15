import assert from "node:assert/strict";
import { test } from "node:test";
import { TICKERS } from "../src/lib/constants.ts";
import { allRecords, signedPct, signedUsd, tickerRecord } from "../src/lib/record.ts";
import { REPLAY_FILE } from "../src/lib/replay.ts";

test("every weekend is counted or skipped for a stated reason, and wins add up", () => {
  for (const r of allRecords()) {
    assert.equal(r.weekends.length, REPLAY_FILE.tickers[r.ticker].length);
    for (const w of r.weekends) assert.equal(w.keepPct === null, w.skip !== null);
    assert.ok(r.sundayWon + r.mondayWon <= r.counted);
  }
  assert.equal(allRecords().length, TICKERS.length);
});

test("NVDAx: the Huang weekend is the best weekend to keep, read from the archive", () => {
  const r = tickerRecord("NVDAx");
  assert.equal(r.best?.friday, "2026-11-20");
  const w = REPLAY_FILE.tickers.NVDAx.find((x) => x.friday === "2026-11-20");
  assert.ok(w?.mondayPoint);
  assert.equal(r.best?.keepPct, (w.mondayPoint.usdPerRawToken / w.sundayPoint.usdPerRawToken - 1) * 100);
});

test("stale or missing Monday prices are never counted", () => {
  for (const t of TICKERS) {
    REPLAY_FILE.tickers[t].forEach((w, i) => {
      const rw = tickerRecord(t).weekends[i];
      if (!w.mondayPoint || w.sundayPoint.stale || w.mondayPoint.stale) assert.equal(rw.keepPct, null);
    });
  }
});

test("signed formats", () => {
  assert.equal(signedPct(22.21), "+22.2%");
  assert.equal(signedPct(-7.33), "−7.3%");
  assert.equal(signedPct(0.01), "0.0%");
  assert.equal(signedUsd(-1.374), "−$1.37");
  assert.equal(signedUsd(3.78), "+$3.78");
});
