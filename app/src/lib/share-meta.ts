import type { Metadata } from "next";
import { CARD_H, CARD_W } from "./card.ts";
import { fridayDateLabel } from "./friday.ts";
import { PAGE_TITLE, type Ticker } from "./constants.ts";
import { cardPath, freshAt, genericCardPath, pagePath, postText } from "./share.ts";
import { verifyShare } from "./share-sign.ts";

const DESCRIPTION = "What a tokenized stock on Solana sells for right now, next to its Friday on-chain price.";

const withCard = (image: string, alt: string, url: string | undefined, canonical?: string): Metadata => ({
  title: PAGE_TITLE,
  description: DESCRIPTION,
  ...(canonical ? { alternates: { canonical } } : {}),
  openGraph: { title: PAGE_TITLE, description: DESCRIPTION, type: "website", ...(url ? { url } : {}), images: [{ url: image, width: CARD_W, height: CARD_H, alt }] },
  twitter: { card: "summary_large_image", title: PAGE_TITLE, description: DESCRIPTION, images: [{ url: image, alt }] },
});

/** The card with no figure, for a name's page or the whole site. */
export function genericMetadata(ticker: Ticker | null = null): Metadata {
  return withCard(genericCardPath(ticker), ticker ? `${ticker}: see what you’d get selling it` : "What you’d get selling your tokenized stock", undefined);
}

/** The card's alt text: dated at both ends and "would sell", like the post text. */
export const shareAlt = (ticker: Ticker, amount: number, at: number, fridayDate: string | null = fridayDateLabel()): string =>
  postText(ticker, amount, new Date(at * 1000).toISOString(), fridayDate);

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
  return withCard(cardPath(ticker, amount, at, sig), shareAlt(ticker, amount, at), pagePath(ticker, amount, at, sig), pagePath(ticker, amount));
}
