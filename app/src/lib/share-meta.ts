import type { Metadata } from "next";
import { CARD_H, CARD_W } from "./card.ts";
import { ptDate, ptDay, ptTime, usd, usdAmount } from "./format.ts";
import { fridayDateLabel } from "./friday.ts";
import { PAGE_TITLE, type Ticker } from "./constants.ts";
import { cardPath, freshAt, genericCardPath, pagePath } from "./share.ts";
import { verifyShare } from "./share-sign.ts";

const DESCRIPTION = "See what a tokenized stock on Solana sells for right now, next to its Dec 4 on-chain price.";

const withCard = (image: string, alt: string, url: string | undefined, canonical?: string, title = PAGE_TITLE, description = DESCRIPTION): Metadata => ({
  title,
  description,
  ...(canonical ? { alternates: { canonical } } : {}),
  openGraph: { title, description, type: "website", ...(url ? { url } : {}), images: [{ url: image, width: CARD_W, height: CARD_H, alt }] },
  twitter: { card: "summary_large_image", title, description, images: [{ url: image, alt }] },
});

/** The card with no figure, for a name's page or the whole site. */
export function genericMetadata(ticker: Ticker | null = null): Metadata {
  return withCard(genericCardPath(ticker), ticker ? `What ${ticker} sells for this weekend` : "A tokenized stock’s weekend price", undefined);
}

/** The card's alt text: the signed figure, dated at both ends, "would sell" like the post text. */
export function shareAlt(ticker: Ticker, amount: number, cents: number, at: number, fridayDate: string | null = fridayDateLabel()): string {
  const iso = new Date(at * 1000).toISOString();
  const friday = fridayDate ? `Friday ${fridayDate}'s` : "The reference day's";
  return `${friday} ${usdAmount(amount)} of ${ticker} would sell for ${usd(cents / 100)} at ${ptTime(iso)} ${ptDay(iso)} ${ptDate(iso)}.`;
}

/**
 * og:image and the X card for one name at one Friday amount. A figure only for a link our server signed (`f` and `s`
 * over name, amount, figure and `at`) with a recent `at` (FRESH_AT_S). Anything else gets the card with no figure.
 */
export function shareMetadata(
  ticker: Ticker,
  amount: number,
  rawAt: string | null | undefined = null,
  rawF: string | null | undefined = null,
  rawS: string | null | undefined = null,
  nowMs: number = Date.now(),
): Metadata {
  const at = freshAt(rawAt, nowMs);
  const f = at === null ? null : verifyShare(ticker, amount, rawF, at, rawS);
  if (at === null || f === null || !rawS) return { ...genericMetadata(ticker), alternates: { canonical: pagePath(ticker, amount) } };
  const sig = { f, s: rawS };
  const figure = usd(f / 100);
  return withCard(
    cardPath(ticker, amount, at, sig),
    shareAlt(ticker, amount, f, at),
    pagePath(ticker, amount, at, sig),
    pagePath(ticker, amount),
    `${ticker} sells for ${figure} right now`,
    `${usdAmount(amount)} of ${ticker} at the ${fridayDateLabel() ?? "reference"} price sells for ${figure} right now, quoted by Jupiter.`,
  );
}
