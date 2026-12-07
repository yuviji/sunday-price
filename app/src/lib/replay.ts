// The weekend replay (research/scope-v2.md, scope B flow 1): what an amount at Friday's on-chain
// price was worth at Sunday 1:00 PM PT and Monday 6:30 AM PT, from GeckoTerminal one-minute closes.
// Prices only, never a sale. Data: src/data/replay.v1.json, built by scripts/build-replay-data.ts.
import replayFile from "../data/replay.v1.json" with { type: "json" };
import { TICKERS, type Ticker } from "./constants.ts";
import { usdAmount } from "./format.ts";

export const REPLAY_LABEL = "Replay · on-chain prices, not a sale";
export const SUNDAY_LABEL = "Sunday · 1:00 PM PT · on-chain price";
export const MONDAY_LABEL = "Monday · 6:30 AM PT · on-chain price";
export const SOURCE_LINE = "Prices: GeckoTerminal by CoinGecko, one-minute candles.";
export const NO_MONDAY_TRADE = "No trade at 6:30 AM PT";
export const NOT_FOR_US = "Not for US persons.";

export const REPLAY_DEFAULT_TICKER: Ticker = "NVDAx";
/** The Jensen Huang weekend, Fri Nov 20 to Mon Nov 23 2026. */
export const REPLAY_DEFAULT_WEEKEND = "2026-11-20";
export const REPLAY_DEFAULT_AMOUNT = 1000;
export const REPLAY_MIN_AMOUNT = 1;
export const REPLAY_MAX_AMOUNT = 1_000_000;

export type ReplayPoint = {
  /** ISO time of the traded candle's open, with the PT offset. */
  tradedPt: string;
  /** "Traded 12:59 PM PT" (the weekday is added when it traded on another day). */
  tradedLine: string;
  usdPerRawToken: number;
  /** More than 60 minutes before the slot's anchor time. */
  stale: boolean;
  minutesBeforeAnchor: number;
  /** The archive's own per-point label, which names the traded minute when it is outside 12:55-12:59. */
  archiveLabel: string;
  /** CoinGecko hourly bracket check: false when over 1% outside it, null when no hourly point. */
  coingeckoPass: boolean | null;
  /** Second-pool check: null when its last trade is outside the 5-minute window. */
  secondPoolPass: boolean | null;
};

export type MarketDay = { date: string; kind: "closed" | "half_day"; note: string };

export type ReplayWeekend = {
  friday: string;
  sunday: string;
  monday: string;
  /** US market holiday or half day on this weekend's Friday or Monday. */
  market: MarketDay | null;
  /** Null Friday: "Last close unavailable". */
  fridayPoint: ReplayPoint | null;
  sundayPoint: ReplayPoint;
  /** Null Monday: "No trade at 6:30 AM PT". */
  mondayPoint: ReplayPoint | null;
  /** The archive's per-weekend Friday check: second pool and CoinGecko. Null with no Friday or no check. */
  fridayCrossChecksPass: boolean | null;
  /** All three points against CoinGecko's hourly bracket. False if any is over 1% outside it. */
  coingeckoPass: boolean | null;
  /** The share multiplier stepped inside this weekend by this much; raw-token ratios include it. */
  multiplierStepPct: number | null;
  flags: string[];
};

export type ReplayFile = {
  schema: "replay/v1";
  generatedBy: string;
  sourceSha256: string;
  unit: string;
  notASale: string;
  labels: { friday: string; sunday: string; monday: string; replay: string; sourceLine: string };
  unavailable: string;
  noMondayTrade: string;
  credit: string;
  onchainCredit: string;
  marketDaysSource: string;
  tickers: Record<Ticker, ReplayWeekend[]>;
  excluded: { ticker: Ticker; friday: string; reason: string }[];
};

export const REPLAY_FILE = replayFile as ReplayFile;

export type AmountCheck = { ok: true; amount: number } | { ok: false; message: string };

/** Whole dollars from $1 to $1,000,000. Commas, spaces and a leading $ are stripped. Empty means $1,000. */
export function checkReplayAmount(text: string | null | undefined): AmountCheck {
  if (text == null || String(text).trim() === "") return { ok: true, amount: REPLAY_DEFAULT_AMOUNT };
  const cleaned = String(text).replace(/[\s,]/g, "").replace(/^\$/, "");
  const range = `from ${usdAmount(REPLAY_MIN_AMOUNT)} to ${usdAmount(REPLAY_MAX_AMOUNT)}`;
  if (!/^\d+$/.test(cleaned)) return { ok: false, message: `Type whole dollars ${range}, like 1000.` };
  const amount = Number(cleaned);
  if (amount < REPLAY_MIN_AMOUNT || amount > REPLAY_MAX_AMOUNT) return { ok: false, message: `Pick an amount ${range}.` };
  return { ok: true, amount };
}

export function replayWeekends(ticker: Ticker, file: ReplayFile = REPLAY_FILE): ReplayWeekend[] {
  return file.tickers[ticker];
}

export function findWeekend(ticker: Ticker, friday: string, file: ReplayFile = REPLAY_FILE): ReplayWeekend | null {
  return file.tickers[ticker].find((w) => w.friday === friday) ?? null;
}

const MONTH_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** "Nov 20 – 23", or "Oct 30 – Nov 2" across a month end. */
export function weekendName(w: Pick<ReplayWeekend, "friday" | "monday">): string {
  const fri = MONTH_DAY.format(new Date(`${w.friday}T00:00:00Z`));
  const mon = MONTH_DAY.format(new Date(`${w.monday}T00:00:00Z`));
  return fri.split(" ")[0] === mon.split(" ")[0] ? `${fri} – ${mon.split(" ")[1]}` : `${fri} – ${mon}`;
}

/** "+6.4%", "−0.9%", "0.0%", from the unrounded ratio. */
export function pctText(pct: number): string {
  const r = Math.round(pct * 10) / 10;
  if (r === 0) return "0.0%";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}%`;
}

export type Slot = "friday" | "sunday" | "monday";

export type ReplayPointView = {
  slot: Slot;
  label: string;
  /** "Traded 12:59 PM PT"; null when there is no trade to show. */
  tradedLine: string | null;
  /** Whole dollars; null whenever a price is missing on either end. Never filled in. */
  dollars: number | null;
  dollarsText: string | null;
  /** Percent from the Friday price, unrounded. Null for Friday and when dollars is null. */
  pctVsFriday: number | null;
  pctVsFridayText: string | null;
  /** Shown in place of a figure: "Last close unavailable" or "No trade at 6:30 AM PT". */
  note: string | null;
  stale: boolean;
};

export type ReplayView = {
  ticker: Ticker;
  weekend: ReplayWeekend;
  weekendName: string;
  amount: number;
  label: string;
  status: "ok" | "no_friday";
  points: [ReplayPointView, ReplayPointView, ReplayPointView];
  /** Monday against Sunday, when both have a figure. */
  mondayVsSundayPct: number | null;
};

/**
 * Scale `amount` (whole USD at Friday's price) by the per-raw-token price ratio inside one weekend.
 * Rounding: the nearest whole dollar of amount × (point price / Friday price), halves up. Whole
 * dollars because the ratio ignores any share-multiplier step inside the weekend (about 0.1% when
 * seen). Percentages come from the unrounded ratio.
 */
export function replay(weekend: ReplayWeekend, ticker: Ticker, amount: number): ReplayView {
  const fri = weekend.fridayPoint;
  const scaled = (p: ReplayPoint) => (fri ? Math.round((amount * p.usdPerRawToken) / fri.usdPerRawToken) : null);
  const pct = (p: ReplayPoint) => (fri ? (p.usdPerRawToken / fri.usdPerRawToken - 1) * 100 : null);

  const view = (slot: Slot, label: string, p: ReplayPoint | null, missing: string): ReplayPointView => {
    if (!p) return { slot, label, tradedLine: null, dollars: null, dollarsText: null, pctVsFriday: null, pctVsFridayText: null, note: missing, stale: false };
    const dollars = slot === "friday" ? amount : scaled(p);
    const change = slot === "friday" ? null : pct(p);
    return {
      slot,
      label,
      tradedLine: p.tradedLine,
      dollars,
      dollarsText: dollars === null ? null : usdAmount(dollars),
      pctVsFriday: change,
      pctVsFridayText: change === null ? null : pctText(change),
      note: null,
      stale: p.stale,
    };
  };

  const sun = weekend.sundayPoint;
  const mon = weekend.mondayPoint;
  return {
    ticker,
    weekend,
    weekendName: weekendName(weekend),
    amount,
    label: REPLAY_LABEL,
    status: fri ? "ok" : "no_friday",
    points: [
      view("friday", REPLAY_FILE.labels.friday, fri, REPLAY_FILE.unavailable),
      view("sunday", SUNDAY_LABEL, sun, REPLAY_FILE.unavailable),
      view("monday", MONDAY_LABEL, mon, NO_MONDAY_TRADE),
    ],
    mondayVsSundayPct: fri && mon ? (mon.usdPerRawToken / sun.usdPerRawToken - 1) * 100 : null,
  };
}

export type ReplayQuery = { ticker: Ticker; weekend: ReplayWeekend; amount: AmountCheck; amountText: string; notice: string | null };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** `?t=NVDAx&w=2026-11-20&a=1000`. Unknown t or w fall back to the default with a notice; a bad a is reported, never replaced. */
export function parseReplayQuery(q: Record<string, string | string[] | undefined>, file: ReplayFile = REPLAY_FILE): ReplayQuery {
  const t = one(q.t);
  const w = one(q.w);
  const a = one(q.a);
  const notices: string[] = [];
  const ticker = TICKERS.find((x) => t != null && x.toLowerCase() === t.toLowerCase());
  if (t != null && !ticker) notices.push(`No replay for ${t}.`);
  const pick = ticker ?? REPLAY_DEFAULT_TICKER;
  let weekend = w != null ? findWeekend(pick, w, file) : null;
  if (w != null && !weekend) notices.push(`No replay for the weekend of ${w}.`);
  weekend ??= findWeekend(pick, REPLAY_DEFAULT_WEEKEND, file) ?? file.tickers[pick][file.tickers[pick].length - 1];
  return { ticker: pick, weekend, amount: checkReplayAmount(a), amountText: a ?? String(REPLAY_DEFAULT_AMOUNT), notice: notices.length ? notices.join(" ") : null };
}
