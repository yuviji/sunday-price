"use client";

import { useEffect, useState } from "react";
import type { Ticker } from "@/lib/constants.ts";
import { atOf, intentUrl, pagePath, postText } from "@/lib/share.ts";

/**
 * A plain link to X's post composer with the text filled in. We post nothing ourselves: the person reads it and
 * presses Post there. The link back is this page at this amount and quote time, whose og:image is the card.
 */
export function ShareLink({ site, ticker, amount, quotedAt, fridayDate }: { site: string; ticker: Ticker; amount: number; quotedAt: string; fridayDate: string | null }) {
  const [origin, setOrigin] = useState(site);
  useEffect(() => setOrigin(window.location.origin), []);
  const href = intentUrl(postText(ticker, amount, quotedAt, fridayDate), origin + pagePath(ticker, amount, atOf(quotedAt)));
  return (
    <a className="share" href={href} target="_blank" rel="noopener noreferrer">
      Share on X
    </a>
  );
}
