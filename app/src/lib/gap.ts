// The gap between the sale and Friday's amount, split into its two honest parts: the price moving since
// Friday, and (when it is real) this sale's own price impact on Jupiter. Neither is ever a fee.
import { PRICE_MOVED } from "./constants.ts";
import { usd, usdAmount } from "./format.ts";

/** film.py REAL_IMPACT_PCT: Jupiter priceImpactPct × 100 at or above this is the sale moving the price. */
export const REAL_IMPACT_PCT = 0.1;

/** At or above this impact the sale's own impact is the story: the page shows the whole gap and the percentage. */
export const LARGE_IMPACT_PCT = 1;

/**
 * Below this share of Friday's amount, the price move is not shown in dollars.
 *
 * The move is measured against Jupiter's own price for the token: proceeds / (1 − impact) is the sale at that
 * price, and one batch of quotes gives the same move per dollar at every size from $100 to $1,000,000. So the
 * split is exact for Jupiter, but Jupiter's price is not the CoinGecko price on the page, and it wanders. Sat
 * Dec 5 2026, 10:52–10:57 PM PT, $1,000 of all six names once a minute: the two sat up to 0.34 points apart
 * (AAPLx: CoinGecko +0.29% since Friday, Jupiter −0.01%). A move inside that band can flip sign between
 * refreshes and contradict the price above it (AAPLx $1,000,000 printed −$57.70, +$298, +$467 and +$974 that
 * night), so a move under twice the widest gap seen, rounded up, prints no dollars.
 */
export const MOVE_FLOOR_PCT = 0.7;

export type Gap =
  /** priceMoved: the price move since Friday carries the gap, so saying so is true. */
  | { kind: "drift"; total: number; priceMoved: boolean }
  /** A real impact and a price move big enough to sign, each in dollars. */
  | { kind: "split"; drift: number; impact: number; impactPct: number }
  /** A real impact whose price move can't be told apart from noise: the whole gap, then the impact as a percentage. */
  | { kind: "impact"; total: number; impactPct: number };

/**
 * `impactPct` is Jupiter priceImpactPct × 100: how far the average fill lands below Jupiter's price for the
 * token today. The value at that price is proceeds / (1 − impact); the drift is that minus Friday's amount, and
 * the impact is the proceeds minus that.
 *
 * - Under REAL_IMPACT_PCT: only the total. The price move is named as the cause only when it carries the gap:
 *   same sign as the total, and the impact under half of it. A missing impact names no cause.
 * - REAL_IMPACT_PCT up to LARGE_IMPACT_PCT: both parts in dollars, unless the move is under MOVE_FLOOR_PCT.
 * - LARGE_IMPACT_PCT and up, or a move under the floor: the total, then the impact as a percentage.
 */
export function splitGap(proceeds: number, fridayAmount: number, impactPct: number | null): Gap {
  const total = proceeds - fridayAmount;
  if (impactPct === null || !Number.isFinite(impactPct) || impactPct >= 100) return { kind: "drift", total, priceMoved: false };
  const atTodaysPrice = proceeds / (1 - impactPct / 100);
  const drift = atTodaysPrice - fridayAmount;
  const impact = proceeds - atTodaysPrice;
  if (impactPct < REAL_IMPACT_PCT) {
    const priceMoved = Math.sign(drift) === Math.sign(total) && Math.abs(impact) < Math.abs(total) / 2;
    return { kind: "drift", total, priceMoved };
  }
  if (impactPct >= LARGE_IMPACT_PCT || Math.abs(drift) < (fridayAmount * MOVE_FLOOR_PCT) / 100) return { kind: "impact", total, impactPct };
  return { kind: "split", drift, impact, impactPct };
}

/** "73.9%", "0.35%". */
export function impactPercent(pct: number): string {
  return `${pct >= 1 ? pct.toFixed(1) : pct.toFixed(2)}%`;
}

/** "+$317.23", "−$3.50", with a real minus sign. The view keeps each one on a single line. */
export function signedUsd(value: number): string {
  return `${value < 0 ? "−" : "+"}${usd(Math.abs(value))}`;
}

/** A signed amount inside a line, as signedUsd writes it. */
export const SIGNED_USD = /[−+]\$[\d,]+\.\d{2}/g;

const isZero = (value: number) => Math.abs(value) < 0.005;

/** The one or two short lines under the quote. Every cause they name is true for Jupiter's reply. */
export function gapLines(gap: Gap, fridayAmount: number): string[] {
  if (gap.kind === "split") {
    const drift = isZero(gap.drift) ? "Price hasn't moved since Friday." : `${PRICE_MOVED}: ${signedUsd(gap.drift)}`;
    return [
      drift,
      `Selling this much at once pushes the price down as it fills: ${signedUsd(gap.impact)}, ${impactPercent(gap.impactPct)} of its value today, by Jupiter's estimate.`,
    ];
  }
  const total = isZero(gap.total)
    ? `Same as Friday's ${usdAmount(fridayAmount)}.`
    : `${usd(Math.abs(gap.total))} ${gap.total < 0 ? "less" : "more"} than Friday's ${usdAmount(fridayAmount)}.`;
  if (gap.kind === "impact") {
    return [total, `Selling this much at once pushes the price down as it fills: on average ${impactPercent(gap.impactPct)} below today's price, by Jupiter's estimate.`];
  }
  return gap.priceMoved && !isZero(gap.total) ? [total, `${PRICE_MOVED}.`] : [total];
}
