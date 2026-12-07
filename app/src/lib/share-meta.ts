import type { Metadata } from "next";
import { CARD_H, CARD_W } from "./card.ts";
import { PAGE_TITLE, type Ticker } from "./constants.ts";
import { usdAmount } from "./format.ts";
import { cardPath, freshAt, genericCardPath, pagePath } from "./share.ts";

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

/**
 * og:image and the X card for one name at one Friday amount. A live figure only for a share we dated: `at` is the
 * sharer's quote time, recent (FRESH_AT_S) and valid. Anything else gets the card with no figure.
 */
export function shareMetadata(ticker: Ticker, amount: number, rawAt: string | null | undefined = null, nowMs: number = Date.now()): Metadata {
  const at = freshAt(rawAt, nowMs);
  if (at === null) return { ...genericMetadata(ticker), alternates: { canonical: pagePath(ticker, amount) } };
  const alt = `${ticker}: what Friday's ${usdAmount(amount)} sells for now`;
  return withCard(cardPath(ticker, amount, at), alt, pagePath(ticker, amount, at), pagePath(ticker, amount));
}
