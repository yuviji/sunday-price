// The weekend replay (research/scope-v2.md, scope B flow 1): what an amount at Friday's on-chain
// price was worth at Sunday 1:00 PM PT and Monday 6:30 AM PT, from GeckoTerminal one-minute closes.
// Prices only, never a sale. Data: src/data/replay.v1.json, built by scripts/build-replay-data.ts.
import replayFile from "../data/replay.v1.json" with { type: "json" };
import { fridayLine, TICKERS, type Ticker } from "./constants.ts";
import { usdAmount } from "./format.ts";

export const REPLAY_LABEL = "These are on-chain prices, not sales.";
export const SUNDAY_LABEL = "Sunday's on-chain price at 1:00 PM PT";
export const MONDAY_LABEL = "Monday's on-chain price at 6:30 AM PT";
export const SOURCE_LINE = "GeckoTerminal one-minute trades.";
export const NO_MONDAY_TRADE = "No trade at 6:30 AM PT";
export { NOT_FOR_US } from "./constants.ts";

export const REPLAY_DEFAULT_TICKER: Ticker = "NVDAx";
/** The latest full weekend, Fri Dec 4 to Mon Dec 7 2026. */
export const REPLAY_DEFAULT_WEEKEND = "2026-12-04";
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

/** "Nov 20", for naming a weekend's own Friday: a bare "Friday" never renders. */
export function dayName(iso: string): string {
  return MONTH_DAY.format(new Date(`${iso}T00:00:00Z`));
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" });

/** The data's holiday note with its weekday dated: "US markets closed Friday, Jun 19 (Juneteenth)." */
export function marketNote(m: MarketDay): string {
  const day = WEEKDAY.format(new Date(`${m.date}T00:00:00Z`));
  return m.note.replace(new RegExp(`\\b${day}\\b`), `${day}, ${dayName(m.date)}`);
}

/** The short line under the weekend: "Markets shut Monday, Sep 7", or the dated half-day note. */
export function marketShort(m: MarketDay): string {
  return m.kind === "closed" ? `Markets shut ${WEEKDAY.format(new Date(`${m.date}T00:00:00Z`))}, ${dayName(m.date)}` : marketNote(m);
}

/** "Nov 20 to 23", or "Oct 30 to Nov 2" across a month end. */
export function weekendName(w: Pick<ReplayWeekend, "friday" | "monday">): string {
  const fri = MONTH_DAY.format(new Date(`${w.friday}T00:00:00Z`));
  const mon = MONTH_DAY.format(new Date(`${w.monday}T00:00:00Z`));
  return fri.split(" ")[0] === mon.split(" ")[0] ? `${fri} to ${mon.split(" ")[1]}` : `${fri} to ${mon}`;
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
      view("friday", fridayLine(dayName(weekend.friday)), fri, REPLAY_FILE.unavailable),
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

// ---- The picker: plain names, weekend headings, the strip of weekends, check lines ----

/** What a newcomer calls each stock. The tickers stay beside them. */
export const STOCK_NAMES: Record<Ticker, string> = {
  NVDAx: "Nvidia",
  SPYx: "S&P 500 fund",
  CRCLx: "Circle",
  TSLAx: "Tesla",
  QQQx: "Nasdaq-100 fund",
  AAPLx: "Apple",
};

/** A plain-words caption, only where research/scope-v2.md states what happened. Never invented. */
const STORIES: Partial<Record<Ticker, Record<string, string>>> = {
  NVDAx: { "2026-11-20": "Nvidia reinstated Jensen Huang before Monday’s open." },
};

export function weekendStory(ticker: Ticker, friday: string): string | null {
  return STORIES[ticker]?.[friday] ?? null;
}

const DAY_MONTH_DAY = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** "Fri Nov 20 – Mon Nov 23". */
export function weekendLong(w: Pick<ReplayWeekend, "friday" | "monday">): string {
  const day = (iso: string) => DAY_MONTH_DAY.format(new Date(`${iso}T00:00:00Z`)).replace(",", "");
  return `${day(w.friday)} – ${day(w.monday)}`;
}

/** The hero's short label: "Friday, Nov 20", "Sunday" (or "Sunday 11:32 AM PT" when its last trade came over an hour early), "Monday 6:30 AM PT". */
export function shortLabel(slot: Slot, point: ReplayPoint | null, friday?: string): string {
  if (slot === "friday") return friday ? `Friday, ${dayName(friday)}` : "The reference";
  if (slot === "monday") return "Monday 6:30 AM PT";
  return point?.stale ? `Sunday ${point.tradedLine.replace(/^Traded /, "")}` : "Sunday";
}

export type StripBar = {
  friday: string;
  /** "Nov 20 – 23" */
  name: string;
  /** move: Friday and Monday both priced. no_friday: Last close unavailable. no_monday: No trade at 6:30 AM PT. */
  kind: "move" | "no_friday" | "no_monday";
  /** Friday to Monday 6:30 AM PT, percent, unrounded. Null unless kind is move. */
  pct: number | null;
  market: MarketDay["kind"] | null;
  /** A cross-check failed somewhere in this weekend. */
  marked: boolean;
};

/** One bar per weekend, oldest first: the move from Friday's price to Monday 6:30 AM PT's. Missing ends stay missing. */
export function stripBars(ticker: Ticker, file: ReplayFile = REPLAY_FILE): StripBar[] {
  return file.tickers[ticker].map((w) => {
    const fri = w.fridayPoint;
    const mon = w.mondayPoint;
    const kind = !fri ? "no_friday" : !mon ? "no_monday" : "move";
    return {
      friday: w.friday,
      name: weekendName(w),
      kind,
      pct: fri && mon ? (mon.usdPerRawToken / fri.usdPerRawToken - 1) * 100 : null,
      market: w.market?.kind ?? null,
      marked: w.coingeckoPass === false || w.fridayCrossChecksPass === false,
    };
  });
}

/**
 * Percent reached by the top and the bottom of the strip. Each side spans the stock's own largest move that
 * way, but never less than `floor`, so a stock that barely moves does not draw its noise as big bars.
 */
export function stripScale(bars: StripBar[], floor = 5): { up: number; down: number } {
  const moves = bars.flatMap((b) => (b.pct === null ? [] : [b.pct]));
  return { up: Math.max(floor, ...moves), down: Math.max(floor, ...moves.map((m) => -m)) };
}

/** The label at the chosen bar's tip. The percent says what it measures, so the strip needs no axis. */
export function stripReadout(bar: StripBar): string {
  if (bar.kind === "no_friday") return `No price on ${dayName(bar.friday)}`;
  if (bar.kind === "no_monday") return "No Monday trade";
  return `${pctText(bar.pct ?? 0)} by Monday`;
}

const MONTH = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short" });

/** Month names under the strip: only the first and the last month, each at the first weekend it starts. */
export function stripMonths(bars: Pick<StripBar, "friday">[]): { i: number; month: string }[] {
  if (!bars.length) return [];
  const month = (i: number) => MONTH.format(new Date(`${bars[i].friday}T00:00:00Z`));
  const last = month(bars.length - 1);
  const lastStart = bars.findIndex((_, i) => month(i) === last);
  return lastStart === 0 ? [{ i: 0, month: last }] : [{ i: 0, month: month(0) }, { i: lastStart, month: last }];
}

/** What a screen reader hears for one weekend on the strip. */
export function stripValueText(bar: StripBar): string {
  const what =
    bar.kind === "no_friday" ? REPLAY_FILE.unavailable : bar.kind === "no_monday" ? NO_MONDAY_TRADE : `Monday ${pctText(bar.pct ?? 0)} from ${dayName(bar.friday)}`;
  const market = bar.market === "closed" ? ", US market holiday" : bar.market === "half_day" ? ", US market half day" : "";
  return `${bar.name}: ${what}${market}`;
}

/** The cross-checks behind one point, as plain lines. A missing check says so; a failed one is never dropped. */
export function checkLines(p: ReplayPoint): string[] {
  const lines: string[] = [];
  if (p.secondPoolPass === true) lines.push("A second pool agrees within 1%.");
  if (p.secondPoolPass === false) lines.push("A second pool is more than 1% away.");
  if (p.coingeckoPass === true) lines.push("CoinGecko's hourly prices agree within 1%.");
  if (p.coingeckoPass === false) lines.push("More than 1% outside CoinGecko's hourly prices around it.");
  if (p.coingeckoPass === null) lines.push("No CoinGecko hourly price close enough to check.");
  return lines;
}

const SLOT_NAMES: Record<Exclude<Slot, "friday">, string> = { sunday: "Sunday's", monday: "Monday's" };

/** The hero's warning when a cross-check fails, naming the points; null when every check passed or none ran. */
export function markLine(w: ReplayWeekend): string | null {
  const points: [Slot, ReplayPoint | null][] = [["friday", w.fridayPoint], ["sunday", w.sundayPoint], ["monday", w.mondayPoint]];
  const off = points.filter(([, p]) => p && (p.coingeckoPass === false || p.secondPoolPass === false));
  if (!off.length) return null;
  const names = off.map(([s]) => (s === "friday" ? `${dayName(w.friday)}'s` : SLOT_NAMES[s]));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const onlyCoinGecko = off.every(([, p]) => p?.secondPoolPass !== false);
  const what = onlyCoinGecko ? "CoinGecko's hourly prices" : "a cross-check";
  return `${list} ${names.length === 1 ? "price is" : "prices are each"} more than 1% from ${what}.`;
}

/** Said beside a Sunday whose last trade came over an hour before 1:00 PM PT; null otherwise. */
export function staleSundayLine(w: ReplayWeekend): string | null {
  const p = w.sundayPoint;
  return p.stale ? `Sunday's last trade before 1:00 PM PT was at ${p.tradedLine.replace(/^Traded /, "")}.` : null;
}

/** The field after it loses focus: a good amount gets its commas, an empty field shows the $1,000 the figures use, a bad one stays as typed. */
export function settledAmountText(text: string): string {
  const check = checkReplayAmount(text);
  return check.ok ? check.amount.toLocaleString("en-US") : text;
}

/** `/replay?t=NVDAx&w=2026-11-20&a=1000`: a link reproduces the view. */
export function replayHref(ticker: Ticker, friday: string, amount: number | string): string {
  return `/replay?${new URLSearchParams({ t: ticker, w: friday, a: String(amount) })}`;
}
