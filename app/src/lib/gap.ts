// The lines under the figure. Each one comes from a single source and is true on its own: the total from
// Jupiter's quote, the price move from CoinGecko, the sale's impact from Jupiter. The page never splits the
// total into dollar parts: that split has to back a "price move" out of Jupiter's own price for the token,
// which wanders away from CoinGecko's and then contradicts the CoinGecko price printed on the same page.
import { fridayDateLabel } from "./friday.ts";

const REF = fridayDateLabel() ?? "the reference day";
import { usd, usdAmount } from "./format.ts";

/** film.py REAL_IMPACT_PCT: Jupiter priceImpactPct × 100 at or above this is the sale moving the price. */
export const REAL_IMPACT_PCT = 0.1;

/**
 * CoinGecko's price has to sit at least this far (in percent) from Friday's before the page says it moved.
 *
 * The total comes from Jupiter, and Jupiter's price for the token is not CoinGecko's. Sat Dec 5 2026,
 * 10:52–10:57 PM PT, $1,000 of all six names once a minute: the two sat up to 0.34 points apart (AAPLx:
 * CoinGecko +0.29% since Friday, Jupiter −0.01%). A CoinGecko move of 0.5% or more leaves Jupiter's price
 * on the same side of Friday's even at that widest gap, so the move line never sits beside a total that
 * Jupiter's own price would not back.
 */
export const MOVE_FLOOR_PCT = 0.5;

export type Gap = {
  /** Jupiter's proceeds minus Friday's amount. */
  total: number;
  /** CoinGecko's price per share now against Friday's, in percent. Null when CoinGecko's price is missing. */
  movePct: number | null;
  /** Jupiter priceImpactPct × 100: how far the average fill lands below Jupiter's price today. */
  impactPct: number | null;
};

const finite = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);

export function gapFor(proceeds: number, fridayAmount: number, fridayPrice: number, priceNow: number | null | undefined, impactPct: number | null): Gap {
  const movePct = finite(priceNow) && priceNow > 0 && fridayPrice > 0 ? (priceNow / fridayPrice - 1) * 100 : null;
  return { total: proceeds - fridayAmount, movePct, impactPct: finite(impactPct) ? impactPct : null };
}

/** "73.9%", "0.35%": one decimal from 1% up, two below. */
export function percent(pct: number): string {
  const abs = Math.abs(pct);
  return `${abs >= 1 ? abs.toFixed(1) : abs.toFixed(2)}%`;
}

const isZero = (value: number) => Math.abs(value) < 0.005;

/**
 * A. The total, always. B. CoinGecko's move since Friday, when it clears MOVE_FLOOR_PCT and points the same
 * way as the total. C. The sale's impact as a percentage, when it reaches REAL_IMPACT_PCT.
 */
export function gapLines(gap: Gap, fridayAmount: number): string[] {
  const { total, movePct, impactPct } = gap;
  const friday = usdAmount(fridayAmount);
  const lines = [isZero(total) ? `The same as the ${REF} ${friday}.` : `${usd(Math.abs(total))} ${total < 0 ? "less" : "more"} than the ${REF} ${friday}.`];
  if (movePct !== null && !isZero(total) && Math.abs(movePct) >= MOVE_FLOOR_PCT && Math.sign(movePct) === Math.sign(total)) {
    lines.push(`Price moved since ${REF}: CoinGecko has it ${movePct < 0 ? "down" : "up"} ${percent(movePct)}.`);
  }
  if (impactPct !== null && impactPct >= REAL_IMPACT_PCT && impactPct < 100) {
    lines.push(`Selling this much at once pushes the price down as it fills: on average ${percent(impactPct)} below Jupiter's price today.`);
  }
  return lines;
}
