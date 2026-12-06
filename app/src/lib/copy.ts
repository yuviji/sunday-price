// Page sentences that depend on the answer's state, kept out of the view so tests can check them.

/** Why there is no Friday price: no trade in the window, or a reference we couldn't verify. */
export function noFridayLine(ticker: string, noTrade: boolean): string {
  return noTrade ? `We found no ${ticker} trade on Solana between 12:55 and 1:00 PM PT Friday.` : "We couldn't verify Friday's price.";
}

/** Can't sell's next step. A token Jupiter won't trade at all has none. */
export function nextStep(code: string | null): string | null {
  if (code === "ZERO_OUT") return "Try a larger amount.";
  if (code === "TOKEN_NOT_TRADABLE" || code === "NOT_TRADABLE") return null;
  return "Try a smaller amount.";
}
