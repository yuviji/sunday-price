import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildReplay, serialize, SOURCE, TARGET } from "../scripts/build-replay-data.ts";
import { CREDIT, FRIDAY_LABEL, GT_CREDIT, TICKERS, UNAVAILABLE } from "../src/lib/constants.ts";
import {
  checkReplayAmount,
  findWeekend,
  MONDAY_LABEL,
  NO_MONDAY_TRADE,
  parseReplayQuery,
  pctText,
  REPLAY_FILE,
  REPLAY_LABEL,
  replay,
  replayWeekends,
  SOURCE_LINE,
  SUNDAY_LABEL,
  weekendName,
} from "../src/lib/replay.ts";
import { calendarRegularHoursOpen } from "../src/lib/session.ts";

const source = readFileSync(SOURCE, "utf8");

function view(ticker: (typeof TICKERS)[number], friday: string, amount = 1000) {
  const w = findWeekend(ticker, friday);
  assert.ok(w, `${ticker} ${friday} is in the replay`);
  return replay(w, ticker, amount);
}

test("the app's replay file is byte-identical to a fresh derivation from weekends.v1.json", () => {
  const fresh = buildReplay(source);
  assert.equal(readFileSync(TARGET, "utf8"), serialize(fresh));
  assert.deepEqual(REPLAY_FILE, fresh);
});

test("the replay file carries prices and pass/fail flags only, no raw bodies and no CoinGecko prices", () => {
  const keys = new Set<string>();
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (keys.add(k), walk(x));
  };
  walk(REPLAY_FILE);
  for (const key of ["coingecko_hour", "price_usd", "bracket", "volume_usd", "source", "second_pool"]) {
    assert.ok(!keys.has(key), `replay.v1.json should not have a ${key} field`);
  }
  assert.ok(!readFileSync(TARGET, "utf8").includes("raw/"));
});

test("labels and credits are exact", () => {
  assert.equal(REPLAY_FILE.labels.friday, FRIDAY_LABEL);
  assert.equal(REPLAY_FILE.labels.sunday, SUNDAY_LABEL);
  assert.equal(REPLAY_FILE.labels.monday, MONDAY_LABEL);
  assert.equal(REPLAY_FILE.labels.replay, REPLAY_LABEL);
  assert.equal(REPLAY_FILE.labels.sourceLine, SOURCE_LINE);
  assert.equal(REPLAY_FILE.unavailable, UNAVAILABLE);
  assert.equal(REPLAY_FILE.noMondayTrade, NO_MONDAY_TRADE);
  assert.equal(REPLAY_FILE.credit, CREDIT);
  assert.equal(REPLAY_FILE.onchainCredit, GT_CREDIT);
  assert.equal(REPLAY_LABEL, "Replay · on-chain prices, not a sale");
  assert.equal(SUNDAY_LABEL, "Sunday · 1:00 PM PT · on-chain price");
  assert.equal(MONDAY_LABEL, "Monday · 6:30 AM PT · on-chain price");
  assert.equal(SOURCE_LINE, "Prices: GeckoTerminal by CoinGecko, one-minute candles.");
  for (const label of [REPLAY_LABEL, SUNDAY_LABEL, MONDAY_LABEL, SOURCE_LINE]) {
    assert.doesNotMatch(label, /\b(close|closed|official|fee|cost)\b/i);
  }
});

test("NVDAx Huang weekend at $1,000: $1,000 / $1,064 / $1,300", () => {
  const v = view("NVDAx", "2026-11-20");
  assert.equal(v.status, "ok");
  assert.equal(v.label, REPLAY_LABEL);
  assert.equal(v.weekendName, "Nov 20 – 23");
  assert.deepEqual(v.points.map((p) => p.dollars), [1000, 1064, 1300]);
  assert.deepEqual(v.points.map((p) => p.dollarsText), ["$1,000", "$1,064", "$1,300"]);
  assert.deepEqual(v.points.map((p) => p.label), [FRIDAY_LABEL, SUNDAY_LABEL, MONDAY_LABEL]);
  assert.deepEqual(v.points.map((p) => p.tradedLine), ["Traded 12:59 PM PT", "Traded 12:59 PM PT", "Traded 6:30 AM PT"]);
  // The unrounded figures from research/scope-v2.md: $1,063.55 and $1,299.91.
  const w = v.weekend;
  assert.ok(w.fridayPoint && w.mondayPoint);
  assert.equal((1000 * w.sundayPoint.usdPerRawToken / w.fridayPoint.usdPerRawToken).toFixed(2), "1063.55");
  assert.equal((1000 * w.mondayPoint.usdPerRawToken / w.fridayPoint.usdPerRawToken).toFixed(2), "1299.91");
  assert.deepEqual(v.points.map((p) => p.pctVsFridayText), [null, "+6.4%", "+30.0%"]);
  assert.equal(v.mondayVsSundayPct?.toFixed(2), "22.22");
  assert.equal(w.coingeckoPass, true);
  assert.equal(w.fridayCrossChecksPass, true);
});

test("NVDAx Nov 6 weekend at $1,000: Sunday $991, Monday $928", () => {
  const v = view("NVDAx", "2026-11-06");
  assert.deepEqual(v.points.map((p) => p.dollars), [1000, 991, 928]);
  assert.deepEqual(v.points.map((p) => p.pctVsFridayText), [null, "−0.9%", "−7.2%"]);
  // Monday 6:30 sits 1.72% outside CoinGecko's 6:00-7:00 AM bracket, so the weekend is marked.
  assert.equal(v.weekend.mondayPoint?.coingeckoPass, false);
  assert.equal(v.weekend.coingeckoPass, false);
});

test("NVDAx Jul 3: Last close unavailable, and no Sunday or Monday dollar figure", () => {
  const v = view("NVDAx", "2026-07-03");
  assert.equal(v.status, "no_friday");
  assert.equal(v.points[0].note, UNAVAILABLE);
  assert.equal(v.points[0].tradedLine, null);
  for (const p of v.points) {
    assert.equal(p.dollars, null);
    assert.equal(p.dollarsText, null);
    assert.equal(p.pctVsFriday, null);
  }
  assert.equal(v.mondayVsSundayPct, null);
  assert.deepEqual(v.weekend.market, { date: "2026-07-03", kind: "closed", note: "US markets closed Friday (Independence Day, observed)." });
});

test("a Monday with no 6:30 trade shows No trade at 6:30 AM PT and no Monday figure (AAPLx: four)", () => {
  const empty = replayWeekends("AAPLx").filter((w) => !w.mondayPoint);
  assert.equal(empty.length, 4);
  for (const w of empty) {
    const v = replay(w, "AAPLx", 1000);
    assert.equal(v.points[2].note, NO_MONDAY_TRADE);
    assert.equal(v.points[2].dollars, null);
    assert.equal(v.points[2].tradedLine, null);
    assert.equal(v.mondayVsSundayPct, null);
  }
});

test("every figure is the rounded ratio of two real points, and a missing point never gets a number", () => {
  for (const t of TICKERS) {
    for (const w of replayWeekends(t)) {
      const v = replay(w, t, 2500);
      const [fri, sun, mon] = v.points;
      if (!w.fridayPoint) {
        assert.ok(v.points.every((p) => p.dollars === null), `${t} ${w.friday}`);
        continue;
      }
      assert.equal(fri.dollars, 2500);
      assert.equal(sun.dollars, Math.round((2500 * w.sundayPoint.usdPerRawToken) / w.fridayPoint.usdPerRawToken));
      assert.equal(mon.dollars, w.mondayPoint ? Math.round((2500 * w.mondayPoint.usdPerRawToken) / w.fridayPoint.usdPerRawToken) : null);
      assert.equal(mon.note, w.mondayPoint ? null : NO_MONDAY_TRADE);
    }
  }
});

test("coverage matches the archive: 25 weekends each (Jun 12 to Nov 27), Dec 4 held back until its Monday", () => {
  for (const t of TICKERS) {
    const ws = replayWeekends(t);
    assert.equal(ws.length, 25, t);
    assert.equal(ws[0].friday, "2026-06-12");
    assert.equal(ws[ws.length - 1].friday, "2026-11-27");
    assert.deepEqual([...ws].sort((a, b) => a.friday.localeCompare(b.friday)), ws);
  }
  assert.deepEqual(REPLAY_FILE.excluded.map((e) => `${e.ticker} ${e.friday}`), TICKERS.map((t) => `${t} 2026-12-04`));
  const withFriday = (t: (typeof TICKERS)[number]) => replayWeekends(t).filter((w) => w.fridayPoint).length;
  const allThree = (t: (typeof TICKERS)[number]) => replayWeekends(t).filter((w) => w.fridayPoint && w.mondayPoint).length;
  assert.equal(withFriday("NVDAx"), 24);
  assert.deepEqual(replayWeekends("NVDAx").filter((w) => !w.fridayPoint).map((w) => w.friday), ["2026-07-03"]);
  assert.equal(withFriday("AAPLx"), 17);
  assert.equal(allThree("AAPLx"), 15);
});

test("only AAPLx Sep 25 fails the Friday cross-checks; multiplier steps are carried", () => {
  const failing = TICKERS.flatMap((t) => replayWeekends(t).filter((w) => w.fridayCrossChecksPass === false).map((w) => `${t} ${w.friday}`));
  assert.deepEqual(failing, ["AAPLx 2026-09-25"]);
  assert.equal(findWeekend("SPYx", "2026-10-30")?.multiplierStepPct?.toFixed(3), "0.173");
  assert.equal(findWeekend("QQQx", "2026-09-18")?.multiplierStepPct?.toFixed(3), "0.073");
  assert.equal(findWeekend("NVDAx", "2026-11-20")?.multiplierStepPct, null);
});

test("holidays and half days: Jun 19, Jul 3, Sep 7, Nov 27; the two Pyth still lists agree with it", () => {
  const marked = replayWeekends("NVDAx").filter((w) => w.market).map((w) => [w.friday, w.market?.date, w.market?.kind]);
  assert.deepEqual(marked, [
    ["2026-06-19", "2026-06-19", "closed"],
    ["2026-07-03", "2026-07-03", "closed"],
    ["2026-09-04", "2026-09-07", "closed"],
    ["2026-11-27", "2026-11-27", "half_day"],
  ]);
  for (const t of TICKERS) assert.deepEqual(replayWeekends(t).map((w) => w.market), replayWeekends("NVDAx").map((w) => w.market));
  // Mon Sep 7 2026 6:30 AM PT is 9:30 ET: closed all day. Fri Nov 27: open at 9:59 AM PT, shut from 10:00.
  assert.equal(calendarRegularHoursOpen(new Date("2026-09-07T13:30:00Z")), false);
  assert.equal(calendarRegularHoursOpen(new Date("2026-09-14T13:30:00Z")), true);
  assert.equal(calendarRegularHoursOpen(new Date("2026-11-27T17:59:00Z")), true);
  assert.equal(calendarRegularHoursOpen(new Date("2026-11-27T18:00:00Z")), false);
});

test("amount: whole dollars from $1 to $1,000,000, commas and $ stripped, empty means $1,000", () => {
  assert.deepEqual(checkReplayAmount(undefined), { ok: true, amount: 1000 });
  assert.deepEqual(checkReplayAmount("  "), { ok: true, amount: 1000 });
  assert.deepEqual(checkReplayAmount("1,000"), { ok: true, amount: 1000 });
  assert.deepEqual(checkReplayAmount("$25,000"), { ok: true, amount: 25000 });
  assert.deepEqual(checkReplayAmount("1"), { ok: true, amount: 1 });
  assert.deepEqual(checkReplayAmount("1000000"), { ok: true, amount: 1_000_000 });
  for (const bad of ["0", "1000001", "12.50", "-5", "abc", "1e3", "$$5", "Infinity"]) {
    assert.equal(checkReplayAmount(bad).ok, false, bad);
  }
  assert.deepEqual(checkReplayAmount("0"), { ok: false, message: "Pick an amount from $1 to $1,000,000." });
});

test("query: defaults to NVDAx, the Huang weekend and $1,000; bad t or w falls back with a notice", () => {
  const d = parseReplayQuery({});
  assert.equal(d.ticker, "NVDAx");
  assert.equal(d.weekend.friday, "2026-11-20");
  assert.deepEqual(d.amount, { ok: true, amount: 1000 });
  assert.equal(d.notice, null);

  const q = parseReplayQuery({ t: "aaplx", w: "2026-09-25", a: "2,500" });
  assert.equal(q.ticker, "AAPLx");
  assert.equal(q.weekend.friday, "2026-09-25");
  assert.deepEqual(q.amount, { ok: true, amount: 2500 });

  const bad = parseReplayQuery({ t: "DOGE", w: "2026-12-04", a: "12.5" });
  assert.equal(bad.ticker, "NVDAx");
  assert.equal(bad.weekend.friday, "2026-11-20");
  assert.equal(bad.amount.ok, false);
  assert.equal(bad.amountText, "12.5");
  assert.equal(bad.notice, "No replay for DOGE. No replay for the weekend of 2026-12-04.");
});

test("weekend names and percent text", () => {
  assert.equal(weekendName({ friday: "2026-10-30", monday: "2026-11-02" }), "Oct 30 – Nov 2");
  assert.equal(weekendName({ friday: "2026-06-12", monday: "2026-06-15" }), "Jun 12 – 15");
  assert.equal(pctText(6.355), "+6.4%");
  assert.equal(pctText(-0.04), "0.0%");
  assert.equal(pctText(-7.18), "−7.2%");
});
