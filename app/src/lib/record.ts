// Weekend track record: across every recorded weekend, did selling at Sunday 1:00 PM PT beat holding to Monday 6:30 AM PT?
// Read from the replay archive (GeckoTerminal one-minute candles). Prices only: nothing here is what a sale would have paid.
import { TICKERS, type Ticker } from "./constants.ts";
import { REPLAY_FILE, type ReplayFile, type ReplayWeekend } from "./replay.ts";

/** Why a weekend is left out of the count. */
export type Skip = "no_monday" | "stale_sunday" | "stale_monday";

export type RecordWeekend = {
  friday: string;
  monday: string;
  /** Monday 6:30 AM PT over Sunday 1:00 PM PT, in percent. Positive: keeping paid more. Null when skipped. */
  keepPct: number | null;
  skip: Skip | null;
};

export type TickerRecord = {
  ticker: Ticker;
  weekends: RecordWeekend[];
  counted: number;
  /** Weekends where Sunday's price was above Monday 6:30 AM PT's. */
  sundayWon: number;
  /** Monday above Sunday. Equal prices count for neither. */
  mondayWon: number;
  medianKeepPct: number | null;
  /** On $1,000 held at Sunday's price: the average change by Monday 6:30 AM PT, in dollars. */
  averageKeepOn1000: number | null;
  best: RecordWeekend | null;
  worst: RecordWeekend | null;
};

export function skipReason(w: ReplayWeekend): Skip | null {
  if (!w.mondayPoint) return "no_monday";
  if (w.sundayPoint.stale) return "stale_sunday";
  if (w.mondayPoint.stale) return "stale_monday";
  return null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function tickerRecord(ticker: Ticker, file: ReplayFile = REPLAY_FILE): TickerRecord {
  const weekends: RecordWeekend[] = file.tickers[ticker].map((w) => {
    const skip = skipReason(w);
    const keepPct = skip || !w.mondayPoint ? null : (w.mondayPoint.usdPerRawToken / w.sundayPoint.usdPerRawToken - 1) * 100;
    return { friday: w.friday, monday: w.monday, keepPct, skip };
  });
  const counted = weekends.filter((w) => w.keepPct !== null);
  const pcts = counted.map((w) => w.keepPct as number);
  const byPct = [...counted].sort((a, b) => (a.keepPct as number) - (b.keepPct as number));
  return {
    ticker,
    weekends,
    counted: counted.length,
    sundayWon: pcts.filter((p) => p < 0).length,
    mondayWon: pcts.filter((p) => p > 0).length,
    medianKeepPct: median(pcts),
    averageKeepOn1000: pcts.length ? (pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10 : null,
    best: byPct.at(-1) ?? null,
    worst: byPct[0] ?? null,
  };
}

export function allRecords(file: ReplayFile = REPLAY_FILE): TickerRecord[] {
  return TICKERS.map((t) => tickerRecord(t, file));
}

/** "+1.3%", "−0.4%", "0.0%". */
export function signedPct(pct: number): string {
  const r = Math.round(pct * 10) / 10;
  if (r === 0) return "0.0%";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}%`;
}

/** "+$12.40", "−$3.10". */
export function signedUsd(value: number): string {
  const r = Math.round(value * 100) / 100;
  const abs = Math.abs(r).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return r === 0 ? "$0.00" : `${r > 0 ? "+" : "−"}$${abs}`;
}
