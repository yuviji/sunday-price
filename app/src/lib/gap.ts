// The gap between the sale and Friday's amount, split into its two honest parts: the price moving since
// Friday, and (when it is real) this sale's own price impact on Jupiter. Neither is ever a fee.
import { PRICE_MOVED } from "./constants.ts";
import { usd, usdAmount } from "./format.ts";

/** film.py REAL_IMPACT_PCT: Jupiter priceImpactPct × 100 at or above this is the sale moving the price. */
export const REAL_IMPACT_PCT = 0.1;

export type Gap =
  /** priceMoved: the price move since Friday carries the gap, so saying so is true. */
  | { kind: "drift"; total: number; priceMoved: boolean }
  | { kind: "split"; drift: number; impact: number; impactPct: number };

/**
 * `impactPct` is Jupiter priceImpactPct × 100: how far the average fill lands below today's price. The value
 * at today's price is proceeds / (1 − impact); the drift is that minus Friday's amount, and the impact is the
 * proceeds minus that. At or above REAL_IMPACT_PCT both parts are shown. Below it only the total is, and the
 * price move is named as the cause only when it carries the gap: same sign as the total, and the impact under
 * half of it. A missing impact names no cause.
 */
export function splitGap(proceeds: number, fridayAmount: number, impactPct: number | null): Gap {
  const total = proceeds - fridayAmount;
  if (impactPct === null || !Number.isFinite(impactPct) || impactPct >= 100) return { kind: "drift", total, priceMoved: false };
  const atTodaysPrice = proceeds / (1 - impactPct / 100);
  const drift = atTodaysPrice - fridayAmount;
  const impact = proceeds - atTodaysPrice;
  if (impactPct >= REAL_IMPACT_PCT) return { kind: "split", drift, impact, impactPct };
  const priceMoved = Math.sign(drift) === Math.sign(total) && Math.abs(impact) < Math.abs(total) / 2;
  return { kind: "drift", total, priceMoved };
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
  if (gap.kind === "drift") {
    if (isZero(gap.total)) return [`Same as Friday's ${usdAmount(fridayAmount)}.`];
    const amount = `${usd(Math.abs(gap.total))} ${gap.total < 0 ? "less" : "more"} than Friday's ${usdAmount(fridayAmount)}.`;
    return gap.priceMoved ? [amount, `${PRICE_MOVED}.`] : [amount];
  }
  const drift = isZero(gap.drift) ? "Price hasn't moved since Friday." : `${PRICE_MOVED}: ${signedUsd(gap.drift)}`;
  return [
    drift,
    `Selling this much at once pushes the price down as it fills: ${signedUsd(gap.impact)}, ${impactPercent(gap.impactPct)} of its value today, by Jupiter's estimate.`,
  ];
}
