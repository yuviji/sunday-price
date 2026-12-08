// The Monday 6:30 AM PT point, ported from data/weekend-history/derive.py (monday_0630_point): the close of the deep
// USDC pool's one-minute candle that OPENS at 6:30:00 AM PT Monday, in USD per raw token as GeckoTerminal reports it,
// with volume above zero. No trade in that minute: no point, never filled. The deep pool is the one the Friday file
// (the archive's data/friday-backfill/onchain-reference.v1.json) names. Fetch is injected so tests run offline.
import { GT, type Ticker, XSTOCK_DECIMALS } from "./constants.ts";
import { FRIDAY_FILE } from "./friday.ts";
import { dig, getJson, type HttpResult, num } from "./http.ts";

const PT = "America/Los_Angeles";
const MONDAY_HOUR = 6;
const MONDAY_MINUTE = 30;

/** Minutes PT is behind UTC at this instant: 480 in winter, 420 in summer. */
function ptBehindUtc(unix: number): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: PT, timeZoneName: "shortOffset" }).formatToParts(new Date(unix * 1000)).find((p) => p.type === "timeZoneName")?.value ?? "";
  const m = /GMT-(\d+)(?::(\d+))?/.exec(name);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : 480;
}

const FIELDS = new Intl.DateTimeFormat("en-US", { timeZone: PT, year: "numeric", month: "numeric", day: "numeric", weekday: "short", hourCycle: "h23" });

/** PT calendar date and weekday (0 = Sunday) at this instant. */
function ptDay(unix: number): { y: number; m: number; d: number; weekday: number } {
  const parts = Object.fromEntries(FIELDS.formatToParts(new Date(unix * 1000)).map((p) => [p.type, p.value]));
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday) };
}

/** Unix seconds of a PT wall-clock time on a calendar day. DST-safe for any time that exists (6:30 AM always does). */
function ptWallToUnix(y: number, m: number, d: number, hour: number, minute: number): number {
  const asUtc = Date.UTC(y, m - 1, d, hour, minute) / 1000;
  const guess = asUtc + ptBehindUtc(asUtc) * 60;
  return asUtc + ptBehindUtc(guess) * 60;
}

/** The first Monday 6:30:00 AM PT strictly after `at` (unix seconds). A quote made at exactly that time grades the next week. */
export function gradingPoint(at: number): number {
  const day = ptDay(at);
  for (let i = 0; i <= 8; i++) {
    const probe = ptDay(ptWallToUnix(day.y, day.m, day.d + i, 12, 0));
    if (probe.weekday !== 1) continue;
    const point = ptWallToUnix(probe.y, probe.m, probe.d, MONDAY_HOUR, MONDAY_MINUTE);
    if (point > at) return point;
  }
  throw new Error("no Monday within 9 days");
}

export type MondayPoint = {
  /** The candle's open, unix seconds: always the grading point. */
  openedAt: number;
  usdPerRawToken: number;
  volumeUsd: number;
  pool: string;
};

export type MondayOutcome =
  | { kind: "ok"; point: MondayPoint }
  /** GeckoTerminal answered, holds a later candle, and holds no trade in that minute. */
  | { kind: "no_trade"; pool: string }
  /** GeckoTerminal answered but holds nothing at or after that minute yet: it may only be behind, so this is not "no trade". */
  | { kind: "not_yet"; pool: string }
  | { kind: "failed"; detail: string; pool: string }
  | { kind: "no_pool" };

export type MondayFetcher = (url: string) => Promise<HttpResult>;

export const mondayPool = (ticker: Ticker): string | null => FRIDAY_FILE.tickers[ticker]?.pool?.address ?? null;

/** The URL asks for the five minutes after the open, so the 6:30 candle is never the page's edge copy (derive.py: the edge copy can carry another open, high and low). */
export function mondayUrl(pool: string, point: number): string {
  return `${GT}/pools/${pool}/ohlcv/minute?aggregate=1&before_timestamp=${point + 180}&limit=5&currency=usd&token=base`;
}

/** An hour of minutes past the open, to find a later candle on a name that skips the first few minutes. */
export const WIDE_WINDOW_S = 3600;

/** The wider ask: every minute from before the open up to 7:30 AM PT, or to now if that is sooner. */
export function mondayWideUrl(pool: string, point: number, nowS: number): string {
  return `${GT}/pools/${pool}/ohlcv/minute?aggregate=1&before_timestamp=${Math.min(nowS, point + WIDE_WINDOW_S)}&limit=${WIDE_WINDOW_S / 60 + 10}&currency=usd&token=base`;
}

/** Reads the candle that opens at `point` from an OHLCV reply. */
export function mondayFromReply(pool: string, point: number, reply: HttpResult): MondayOutcome {
  const rows = dig(reply.json, "data", "attributes", "ohlcv_list");
  if (reply.status !== 200 || !Array.isArray(rows)) return { kind: "failed", detail: reply.error ?? `HTTP ${reply.status}`, pool };
  let later = false;
  for (const row of rows) {
    if (Array.isArray(row) && typeof row[0] === "number" && row[0] > point) later = true;
    if (!Array.isArray(row) || row[0] !== point) continue;
    const close = num(row[4]);
    const volume = num(row[5]);
    if (close !== null && close > 0 && volume !== null && volume > 0) return { kind: "ok", point: { openedAt: point, usdPerRawToken: close, volumeUsd: volume, pool } };
  }
  return later ? { kind: "no_trade", pool } : { kind: "not_yet", pool };
}

/** After this long past the candle, GeckoTerminal's answer for it will not change. */
export const SETTLED_AFTER_S = 600;

/**
 * Asks for the minutes around the open. When that holds nothing at or after the minute and the minute is long past, the
 * name may simply have skipped its first minutes, so one wider ask looks for any later candle: one there means no trade.
 */
export async function fetchMonday(ticker: Ticker, point: number, fetcher: MondayFetcher = (url) => getJson(url), nowS: number = point): Promise<MondayOutcome> {
  const pool = mondayPool(ticker);
  if (!pool) return { kind: "no_pool" };
  const ask = (url: string) => fetcher(url).catch((err): HttpResult => ({ status: null, json: null, text: "", error: String(err), at: new Date().toISOString() }));
  const first = mondayFromReply(pool, point, await ask(mondayUrl(pool, point)));
  if (first.kind !== "not_yet" || nowS < point + SETTLED_AFTER_S) return first;
  const wide = mondayFromReply(pool, point, await ask(mondayWideUrl(pool, point, nowS)));
  return wide.kind === "ok" || wide.kind === "no_trade" ? wide : first;
}

/** What `raw` base units were worth at that price: raw ÷ 10^8 × USD per raw token, as the Friday value is worked out in holdings.ts. */
export const valueUsd = (raw: bigint, usdPerRawToken: number): number => (Number(raw) / 10 ** XSTOCK_DECIMALS) * usdPerRawToken;

const settled = new Map<string, MondayOutcome>();

/** A finished Monday minute is asked for once per process; anything else (an error, a reply with no later candle, a candle still settling) is asked again. */
export async function mondayOutcome(ticker: Ticker, point: number, nowS: number, fetcher?: MondayFetcher): Promise<MondayOutcome> {
  const key = `${ticker}:${point}`;
  const hit = settled.get(key);
  if (hit) return hit;
  const out = await fetchMonday(ticker, point, fetcher, nowS);
  if ((out.kind === "ok" || out.kind === "no_trade") && nowS >= point + SETTLED_AFTER_S) {
    if (settled.size > 200) settled.clear();
    settled.set(key, out);
  }
  return out;
}

/** For tests. */
export const resetMondayCache = (): void => settled.clear();
