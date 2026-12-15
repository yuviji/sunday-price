// Page sentences that depend on the answer's state, kept out of the view so tests can check them.
import { ptTime, usdAmount } from "./format.ts";
import { moneyFloor } from "../ui/fmt.ts";

/** Why there is no Friday price: no trade in the window, or a reference we couldn't verify. */
export function noFridayLine(ticker: string, noTrade: boolean, day: string): string {
  return noTrade ? `We found no ${ticker} trade on Solana between 12:55 and 1:00 PM PT on ${day}.` : `We couldn't verify the ${day} price.`;
}

/** The figure's label. Without a Friday price there is no Friday bag for "it" to mean, so the amount stands in, as on the card. */
export function sellLabel(fridayOk: boolean, amount: number): string {
  return fridayOk ? "sells for" : `${usdAmount(amount)} sells for`;
}

/** Can't sell's next step. A token Jupiter won't trade at all has none. */
export function nextStep(code: string | null, amount?: number): string | null {
  if (code === "TOKEN_NOT_TRADABLE" || code === "NOT_TRADABLE") return null;
  const presets = [100, 1_000, 10_000, 100_000];
  if (code === "ZERO_OUT") {
    const up = presets.find((p) => amount === undefined || p > amount);
    return up ? `Try ${usdAmount(up)}.` : "Try a larger amount.";
  }
  const down = [...presets].reverse().find((p) => amount === undefined || p < amount);
  return down ? `Try ${usdAmount(down)}.` : "Try a smaller amount.";
}

/** What looking up the route's pools on GeckoTerminal gave, when none of them came back with a reserve. */
export type RouteLook = { pools: number; failed: boolean };

const thePools = (n: number) => (n === 1 ? "the pool on this route holds" : "the pools on this route hold");

/**
 * Why the route's pools give no number. "Doesn't say" only when GeckoTerminal answered (pool not listed, or
 * listed with no reserve); a failed call (429, timeout) says the call failed. Empty when there was no route.
 */
export function routeNote(look: RouteLook): string {
  if (look.pools === 0) return "";
  return look.failed
    ? `GeckoTerminal didn't answer when we asked how much ${thePools(look.pools)}.`
    : `GeckoTerminal doesn't say how much ${thePools(look.pools)}.`;
}

/**
 * The sentence naming the deepest pool, split around the pool's link: [before, after]. When the route call
 * failed, the deepest pool's number can only be GeckoTerminal's earlier answer, remembered for up to a
 * minute, so the sentence gives that answer's time instead of presenting it as a reply to this call.
 */
export function deepestPoolLine(look: RouteLook, checkedAt: string, size: string | null): [string, string] {
  const note = routeNote(look);
  const when = Number.isFinite(Date.parse(checkedAt)) ? `, from ${ptTime(checkedAt)},` : "";
  const who = !note ? "GeckoTerminal" : look.failed ? `${note} Its last answer${when}` : `${note} It`;
  return size === null ? [`${who} doesn't say how much the deepest`, "holds."] : [`${who} says the deepest`, `holds ${size}.`];
}

/**
 * The liquidity sentence when Friday's pool gave no number either: none on record, not listed, or the call
 * failed. `asked` is how many different pools went into the call.
 */
export function missingPoolLine(look: RouteLook, deepest: "none" | "unlisted" | "failed", asked: number): string {
  if (deepest === "failed" && (look.pools === 0 || look.failed)) {
    return `GeckoTerminal didn't answer when we asked how much ${asked === 1 ? "the pool holds" : "the pools hold"}.`;
  }
  const note = routeNote(look);
  const then = note ? " It" : "GeckoTerminal";
  if (deepest === "failed") return `${note}${then} didn't answer when we asked about the deepest pool.`;
  if (deepest === "unlisted") return `${note}${then} doesn't list the deepest pool we have on record.`;
  return `${note}${note ? " " : ""}We have no pool on record for this stock.`;
}

/** The steps line on holdings and the decide screen: why the two figures differ, without subtracting them. */
export const AVERAGE_LINE = "CoinGecko's price is an average across markets. Selling pays Jupiter's quote.";

/** The one primary button on the decide screen. The dollars are the swap's on-chain minimum, never the quote. */
export function buttonLabel(minOutUsdc: number): string {
  return `Sell for at least ${moneyFloor(minOutUsdc)}`;
}
