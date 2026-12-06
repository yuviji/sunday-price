// The gap between the sale and Friday's amount, split into its two honest parts: the price moving since
// Friday, and (when it is real) this sale's own price impact on Jupiter. Neither is ever a fee.
import { PRICE_MOVED } from "./constants.ts";
import { usd, usdAmount } from "./format.ts";

/** film.py REAL_IMPACT_PCT: Jupiter priceImpactPct × 100 at or above this is the sale moving the price. */
export const REAL_IMPACT_PCT = 0.1;

export type Gap =
  | { kind: "drift"; total: number }
  | { kind: "split"; drift: number; impact: number; impactPct: number };

/**
 * `impactPct` is Jupiter priceImpactPct × 100. Below REAL_IMPACT_PCT (or missing) the whole gap is the
 * price. Above it, the value at today's price is proceeds / (1 − impact); the drift is that minus Friday's
 * amount, and the impact is the proceeds minus that.
 */
export function splitGap(proceeds: number, fridayAmount: number, impactPct: number | null): Gap {
  if (impactPct === null || !(impactPct >= REAL_IMPACT_PCT) || impactPct >= 100) {
    return { kind: "drift", total: proceeds - fridayAmount };
  }
  const atTodaysPrice = proceeds / (1 - impactPct / 100);
  return { kind: "split", drift: atTodaysPrice - fridayAmount, impact: proceeds - atTodaysPrice, impactPct };
}

/** "73.9%", "0.35%". */
export function impactPercent(pct: number): string {
  return `${pct >= 1 ? pct.toFixed(1) : pct.toFixed(2)}%`;
}

/** "+$317.23", "−$3.50": a real minus sign, joined to the amount so a line never breaks between them. */
export function signedUsd(value: number): string {
  return `${value < 0 ? "−" : "+"}\u2060${usd(Math.abs(value))}`;
}

const isZero = (value: number) => Math.abs(value) < 0.005;

/** The one or two short lines under the quote. */
export function gapLines(gap: Gap, fridayAmount: number): string[] {
  if (gap.kind === "drift") {
    if (isZero(gap.total)) return [`Same as Friday's ${usdAmount(fridayAmount)}.`];
    return [`${usd(Math.abs(gap.total))} ${gap.total < 0 ? "less" : "more"} than Friday's ${usdAmount(fridayAmount)}.`, `${PRICE_MOVED}.`];
  }
  const drift = isZero(gap.drift) ? "Price hasn't moved since Friday." : `${PRICE_MOVED}: ${signedUsd(gap.drift)}`;
  return [drift, `Selling this much moves the price ${impactPercent(gap.impactPct)}: ${signedUsd(gap.impact)}, by Jupiter's estimate.`];
}
