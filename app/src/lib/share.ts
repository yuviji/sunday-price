// The X post and the links around the share card. Small and client-safe: the drawing code (card.ts) stays on the server.
import { MAX_AMOUNT, MIN_AMOUNT, type Ticker } from "./constants.ts";
import { ptDay, ptTime, usdAmount } from "./format.ts";

/** Amount in a URL: the page's own check bounds, two decimals at most. Null when the page wouldn't take it. */
export function shareAmount(amount: number): number | null {
  const rounded = Math.round(amount * 100) / 100;
  return rounded >= MIN_AMOUNT && rounded <= MAX_AMOUNT ? rounded : null;
}

/**
 * "What Friday's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday." The card's "now" is true only because this
 * line dates it. "would sell", never "sold": the figure is a Jupiter quote, not a sale.
 */
export function postText(ticker: string, amount: number, quotedAt: string): string {
  return `What Friday's ${usdAmount(amount)} of ${ticker} would sell for at ${ptTime(quotedAt)} ${ptDay(quotedAt)}.`;
}

export const pagePath = (ticker: Ticker, amount: number) => `/${ticker}?amount=${amount}`;
export const cardPath = (ticker: Ticker, amount: number) => `/api/card?ticker=${ticker}&amount=${amount}`;

export function intentUrl(text: string, url: string): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}
