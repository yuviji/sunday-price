// The X post and the links around the share card. Small and client-safe: the drawing code (card.ts) stays on the server.
import { MAX_AMOUNT, MIN_AMOUNT, type Ticker } from "./constants.ts";
import { ptDate, ptDay, ptTime, usdAmount } from "./format.ts";

/** Amount in a URL: the page's own check bounds, two decimals at most. Null when the page wouldn't take it. */
export function shareAmount(amount: number): number | null {
  const rounded = Math.round(amount * 100) / 100;
  return rounded >= MIN_AMOUNT && rounded <= MAX_AMOUNT ? rounded : null;
}

/**
 * "What Friday Dec 4's $1,000 of NVDAx would sell for at 1:19 PM PT Sunday Dec 6." Both ends are dated so the post reads
 * true after the next Friday. The signed figure on the card is the server's quote at that time, so this line dates it. "would sell", never "sold" or "now".
 */
export function postText(ticker: string, amount: number, quotedAt: string, fridayDate: string | null): string {
  const friday = fridayDate ? `Friday ${fridayDate}'s` : "the reference day's";
  return `What ${friday} ${usdAmount(amount)} of ${ticker} would sell for at ${ptTime(quotedAt)} ${ptDay(quotedAt)} ${ptDate(quotedAt)}.`;
}

/** How far ahead of the server's clock a quote time may be (clock drift), in seconds. */
export const AT_SKEW_S = 120;

/** The quote's time as unix seconds for the share URLs, or null for a time that isn't one. */
export function atOf(quotedAt: string): number | null {
  const ms = Date.parse(quotedAt);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/**
 * A share URL's `at`: whole unix seconds, not more than two minutes ahead of now. Anything else is ignored (null), so a
 * bad value gives the plain page and card. It is only a cache key: X caches a card by its URL, so a new share gets a
 * new URL. Nothing draws it and it never picks an old quote.
 */
export function parseAt(raw: string | null | undefined, nowMs: number = Date.now()): number | null {
  if (!raw || !/^\d{10,11}$/.test(raw)) return null;
  const at = Number(raw);
  return at * 1000 > nowMs + AT_SKEW_S * 1000 ? null : at;
}

/** How old a share's `at` may be for its link to carry a live figure (10 minutes). Older, missing or bad: the figure-free card. */
export const FRESH_AT_S = 10 * 60;

/**
 * The share URL's `at` when it dates a recent share: valid (parseAt) and no more than FRESH_AT_S old. Else null, and the
 * link gets the card with no figure. The date is what lets X's cache or a re-crawl of an old post never draw a new figure.
 */
export function freshAt(raw: string | null | undefined, nowMs: number = Date.now()): number | null {
  const at = parseAt(raw, nowMs);
  return at !== null && nowMs / 1000 - at <= FRESH_AT_S ? at : null;
}

/** A signed figure as it rides in a link: `f` is whole cents, `s` the server's signature over name, amount, f and at. */
export type SigParams = { f: number; s: string };

const withAt = (path: string, at: number | null | undefined, sig?: SigParams | null) =>
  at ? `${path}&at=${at}${sig ? `&f=${sig.f}&s=${sig.s}` : ""}` : path;
export const pagePath = (ticker: Ticker, amount: number, at?: number | null, sig?: SigParams | null) => withAt(`/${ticker}?amount=${amount}`, at, sig);
export const cardPath = (ticker: Ticker, amount: number, at?: number | null, sig?: SigParams | null) =>
  withAt(`/api/card?ticker=${ticker}&amount=${amount}`, at, sig);

/** The card with no figure: for a name (`ticker`) or the whole site. */
export const genericCardPath = (ticker?: Ticker | null) => `/api/card?${ticker ? `ticker=${ticker}&` : ""}generic=1`;

export function intentUrl(text: string, url: string): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}
