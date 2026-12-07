// Friday's on-chain reference, from a byte-identical copy of data/friday-backfill/onchain-reference.v1.json.
// evaluateOnchainTicker is a port of data/friday-backfill/onchain_rule.mjs; test/friday.test.ts checks that
// both give the same verdict on the real file and on broken copies of it.
import v1 from "../data/onchain-reference.v1.json" with { type: "json" };
import { FRIDAY_LABEL, type Ticker, XSTOCK_DECIMALS } from "./constants.ts";

const MINUTE = 60_000;
const WINDOW = 5 * MINUTE;

type Candle = {
  start_pt?: string;
  end_pt?: string;
  close_usd_per_raw_token?: number;
  volume_usd?: number;
  forward_filled?: boolean;
};

export type OnchainRow = {
  ticker?: string;
  mint?: string;
  pool?: { address?: string; dex?: string; name?: string };
  candle?: Candle | null;
  scaled_ui_amount?: { multiplier_used?: number };
  price_usd_per_ui_share?: number;
  shares_for_100?: { ui_amount?: number; raw_token_amount?: string };
  pass?: boolean;
};

export type OnchainFile = {
  schema?: string;
  label?: string;
  bell_pt?: string;
  credit?: string;
  onchain_credit?: string;
  deep_pick?: string | null;
  tickers: Record<string, OnchainRow | undefined>;
};

export type FridayRef =
  | {
      ok: true;
      ticker: string;
      priceUiShare: number;
      closeUsdPerRawToken: number;
      multiplier: number;
      candleStartPt: string;
      candleVolumeUsd: number;
      pool: { address: string; dex: string; name: string };
    }
  | { ok: false; ticker: string; reason: string };

export const FRIDAY_FILE = v1 as OnchainFile;

// onchain_rule.mjs's own reasons for the three ways a window can hold no trade.
const NO_CANDLE = "no on-chain candle recorded";
const NO_VOLUME = "no volume in that minute (empty interval)";
const OUTSIDE_WINDOW = "candle is outside 12:55:00–13:00:00 PT";
const NO_TRADE_REASONS = new Set([NO_CANDLE, NO_VOLUME, OUTSIDE_WINDOW]);

/** True when the rule failed because no trade happened in the window, not because the reference couldn't be verified. */
export function noTradeInWindow(reason: string): boolean {
  return NO_TRADE_REASONS.has(reason);
}

export function evaluateOnchainTicker(file: OnchainFile, ticker: string): FridayRef {
  const row = file.tickers?.[ticker];
  const fail = (reason: string): FridayRef => ({ ok: false, ticker, reason });
  const bell = Date.parse(file.bell_pt ?? "");
  if (!Number.isFinite(bell)) return fail("file has no usable bell_pt");
  if (!row?.candle) return fail(NO_CANDLE);
  const c = row.candle;
  if (c.forward_filled !== false) return fail("forward_filled is not false");
  if (!((c.volume_usd ?? 0) > 0)) return fail(NO_VOLUME);
  const start = Date.parse(c.start_pt ?? "");
  const end = Date.parse(c.end_pt ?? "");
  if (!Number.isFinite(start) || end - start !== MINUTE) return fail("not a 1-minute candle");
  if (start % MINUTE !== 0) return fail("candle does not start on a whole minute");
  if (start < bell - WINDOW || end > bell) return fail(OUTSIDE_WINDOW);
  const m = row.scaled_ui_amount?.multiplier_used;
  if (!(typeof m === "number" && m > 0)) return fail("missing scaled_ui_amount.multiplier_used");
  const raw = c.close_usd_per_raw_token;
  if (!(typeof raw === "number" && raw > 0)) return fail("candle has no price");
  const ui = raw / m;
  if (typeof row.price_usd_per_ui_share === "number" && Math.abs(row.price_usd_per_ui_share - ui) > 1e-12 * ui) {
    return fail("price_usd_per_ui_share is not close_usd_per_raw_token / multiplier_used");
  }
  if (!row.pool?.address) return fail("no pool recorded");
  return {
    ok: true,
    ticker,
    priceUiShare: ui,
    closeUsdPerRawToken: raw,
    multiplier: m,
    candleStartPt: c.start_pt as string,
    candleVolumeUsd: c.volume_usd as number,
    pool: { address: row.pool.address, dex: row.pool.dex ?? "", name: row.pool.name ?? "" },
  };
}

/** The file's own label and recorded verdicts must agree with the rule, or nothing from it is shown. */
export function fileProblems(file: OnchainFile): string[] {
  const problems: string[] = [];
  if (file.schema !== "onchain-reference/v1") problems.push(`schema is ${file.schema}`);
  if (file.label !== FRIDAY_LABEL) problems.push("label is not exact");
  for (const ticker of Object.keys(file.tickers ?? {})) {
    const ev = evaluateOnchainTicker(file, ticker);
    if (file.tickers[ticker]?.pass !== ev.ok) problems.push(`${ticker}: recorded pass disagrees with the rule`);
  }
  return problems;
}

export function fridayRef(ticker: Ticker, file: OnchainFile = FRIDAY_FILE): FridayRef {
  const problems = fileProblems(file);
  if (problems.length) return { ok: false, ticker, reason: `reference file rejected: ${problems.join("; ")}` };
  return evaluateOnchainTicker(file, ticker);
}

/**
 * Raw token units that `amountUsd` bought at Friday's candle, exactly as data/friday-backfill/verify.py:
 * floor(amount / usd_per_raw_token * 1e8). Raw units are what a holder keeps, so a later
 * scaledUiAmount multiplier change does not alter the bag.
 */
export function rawInFor(amountUsd: number, closeUsdPerRawToken: number): bigint {
  return BigInt(Math.floor((amountUsd / closeUsdPerRawToken) * 10 ** XSTOCK_DECIMALS));
}

/** UI shares that `amountUsd` bought at Friday's per-share price. */
export function sharesFor(amountUsd: number, priceUiShare: number): number {
  return amountUsd / priceUiShare;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The reference file's own Friday as "Dec 4", for text that must stay true after the next Friday. Null if the file has no date. */
export function fridayDateLabel(file: { close_date?: string } = FRIDAY_FILE as { close_date?: string }): string | null {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(file.close_date ?? "");
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return null;
  return `${MONTHS[Number(m[1]) - 1]} ${Number(m[2])}`;
}
