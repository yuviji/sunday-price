// Builds src/data/replay.v1.json from data/weekend-history/weekends.v1.json: only the points the
// weekend replay shows, no raw API bodies and no CoinGecko prices (pass/fail flags only).
// Run from app/: npm run replay-data. test/replay-data.test.ts fails if the copy drifts.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { TICKERS, type Ticker } from "../src/lib/constants.ts";
import type { MarketDay, ReplayFile, ReplayPoint, ReplayWeekend } from "../src/lib/replay.ts";

export const SOURCE = fileURLToPath(new URL("../../data/weekend-history/weekends.v1.json", import.meta.url));
export const TARGET = fileURLToPath(new URL("../src/data/replay.v1.json", import.meta.url));

const NOT_YET = "Monday 6:30 AM PT had not happened when the archive was fetched";
const NO_MONDAY_TRADE = "No trade at 6:30 AM PT";
const UNAVAILABLE = "Last close unavailable";

/** Keyed by the weekend's Friday. */
const MARKET_DAYS: Record<string, MarketDay> = {
  "2026-06-19": { date: "2026-06-19", kind: "closed", note: "US markets closed Friday (Juneteenth)." },
  "2026-07-03": { date: "2026-07-03", kind: "closed", note: "US markets closed Friday (Independence Day, observed)." },
  "2026-09-04": { date: "2026-09-07", kind: "closed", note: "US markets closed Monday (Labor Day)." },
  "2026-11-27": { date: "2026-11-27", kind: "half_day", note: "US regular hours ended 10:00 AM PT Friday (half day)." },
};
const MARKET_DAYS_SOURCE =
  "The four days research/scope-v2.md flow 1 lists. Sep 7 (closed) and Nov 27 (13:00 ET early close) match Pyth's US-equity schedule stored in src/lib/session.ts (NYSE_SCHEDULE, from Hermes on Dec 5 2026); that schedule has rolled past Jun 19 and Jul 3 2026.";

type SourcePoint = {
  traded_pt: string;
  traded_line: string;
  close_usd_per_raw_token: number;
  stale: boolean;
  minutes_before_anchor: number;
  label: string;
  second_pool: { inside_5_minute_window: boolean; disagrees_over_1pct: boolean | null } | null;
  coingecko_hour: { disagrees_over_1pct: boolean } | null;
};

type SourceWeekend = {
  friday: string;
  friday_point: SourcePoint | null;
  sunday_point: SourcePoint | null;
  monday_0630_point: SourcePoint | null;
  monday_0630_point_null_reason?: string;
  friday_cross_checks_pass: boolean | null;
  multiplier_step?: { step_pct: number };
  flags: string[];
};

type Source = {
  not_a_sale: string;
  labels: { friday: string; sunday_in_window: string; monday_0630: string; replay: string; source_line: string };
  credit: string;
  onchain_credit: string;
  tickers: Record<Ticker, { weekends: SourceWeekend[] }>;
};

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function point(p: SourcePoint): ReplayPoint {
  const second = p.second_pool && p.second_pool.inside_5_minute_window ? p.second_pool.disagrees_over_1pct : null;
  return {
    tradedPt: p.traded_pt,
    tradedLine: p.traded_line,
    usdPerRawToken: p.close_usd_per_raw_token,
    stale: p.stale,
    minutesBeforeAnchor: p.minutes_before_anchor,
    archiveLabel: p.label,
    coingeckoPass: p.coingecko_hour ? !p.coingecko_hour.disagrees_over_1pct : null,
    secondPoolPass: second == null ? null : !second,
  };
}

function weekend(ticker: Ticker, w: SourceWeekend): ReplayWeekend {
  if (!w.sunday_point) throw new Error(`${ticker} ${w.friday}: no Sunday point; the replay has no state for that yet`);
  if (!w.monday_0630_point && w.monday_0630_point_null_reason !== NO_MONDAY_TRADE) {
    throw new Error(`${ticker} ${w.friday}: Monday is null for an unknown reason: ${w.monday_0630_point_null_reason}`);
  }
  const points = [w.friday_point, w.sunday_point, w.monday_0630_point].filter((p) => p !== null);
  const cg = points.map((p) => p.coingecko_hour).filter((c) => c !== null);
  return {
    friday: w.friday,
    sunday: addDays(w.friday, 2),
    monday: addDays(w.friday, 3),
    market: MARKET_DAYS[w.friday] ?? null,
    fridayPoint: w.friday_point && point(w.friday_point),
    sundayPoint: point(w.sunday_point),
    mondayPoint: w.monday_0630_point && point(w.monday_0630_point),
    fridayCrossChecksPass: w.friday_cross_checks_pass,
    coingeckoPass: cg.length ? cg.every((c) => !c.disagrees_over_1pct) : null,
    multiplierStepPct: w.multiplier_step?.step_pct ?? null,
    flags: w.flags,
  };
}

export function buildReplay(sourceText: string): ReplayFile {
  const src = JSON.parse(sourceText) as Source;
  const tickers = {} as Record<Ticker, ReplayWeekend[]>;
  const excluded: ReplayFile["excluded"] = [];
  for (const t of TICKERS) {
    tickers[t] = [];
    for (const w of [...src.tickers[t].weekends].sort((a, b) => a.friday.localeCompare(b.friday))) {
      if (w.monday_0630_point_null_reason === NOT_YET) {
        excluded.push({ ticker: t, friday: w.friday, reason: "Monday 6:30 AM PT had not happened when the archive was fetched; re-run fetch.py and derive.py after it." });
        continue;
      }
      tickers[t].push(weekend(t, w));
    }
  }
  return {
    schema: "replay/v1",
    generatedBy: "app/scripts/build-replay-data.ts from data/weekend-history/weekends.v1.json",
    sourceSha256: createHash("sha256").update(sourceText).digest("hex"),
    unit: "USD per raw token: the close of a GeckoTerminal one-minute candle on the deep USDC pool. Not a per-share price.",
    notASale: src.not_a_sale,
    labels: {
      friday: src.labels.friday,
      sunday: src.labels.sunday_in_window,
      monday: src.labels.monday_0630,
      replay: src.labels.replay,
      sourceLine: src.labels.source_line,
    },
    unavailable: UNAVAILABLE,
    noMondayTrade: NO_MONDAY_TRADE,
    credit: src.credit,
    onchainCredit: src.onchain_credit,
    marketDaysSource: MARKET_DAYS_SOURCE,
    tickers,
    excluded,
  };
}

export function serialize(file: ReplayFile): string {
  return `${JSON.stringify(file, null, 1)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = serialize(buildReplay(readFileSync(SOURCE, "utf8")));
  writeFileSync(TARGET, out);
  console.log(`wrote ${TARGET} (${out.length} bytes)`);
}
