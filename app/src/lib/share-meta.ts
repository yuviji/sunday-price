import type { Metadata } from "next";
import { CARD_H, CARD_W } from "./card.ts";
import { PAGE_TITLE, type Ticker } from "./constants.ts";
import { usdAmount } from "./format.ts";
import { cardPath, pagePath } from "./share.ts";

const DESCRIPTION = "What a tokenized stock on Solana sells for right now, next to its Friday on-chain price.";

/** og:image and the X card for one name at one Friday amount. The image is drawn live (api/card); `at` (the sharer's quote time) only gives each share its own image URL. */
export function shareMetadata(ticker: Ticker, amount: number, at: number | null = null): Metadata {
  const alt = `${ticker}: what Friday's ${usdAmount(amount)} sells for now`;
  const images = [{ url: cardPath(ticker, amount, at), width: CARD_W, height: CARD_H, alt }];
  return {
    title: PAGE_TITLE,
    description: DESCRIPTION,
    alternates: { canonical: pagePath(ticker, amount) },
    openGraph: { title: PAGE_TITLE, description: DESCRIPTION, type: "website", url: pagePath(ticker, amount, at), images },
    twitter: { card: "summary_large_image", title: PAGE_TITLE, description: DESCRIPTION, images: [{ url: cardPath(ticker, amount, at), alt }] },
  };
}
