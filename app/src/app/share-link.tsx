"use client";

import { useEffect, useState } from "react";
import type { Ticker } from "@/lib/constants.ts";
import { intentUrl, pagePath, postText } from "@/lib/share.ts";

/**
 * A plain link to X's post composer with the text filled in. We post nothing ourselves: the person reads it and
 * presses Post there. The link back is this page at this amount, whose og:image is the card.
 */
export function ShareLink({ site, ticker, amount, quotedAt }: { site: string; ticker: Ticker; amount: number; quotedAt: string }) {
  const [origin, setOrigin] = useState(site);
  useEffect(() => setOrigin(window.location.origin), []);
  const href = intentUrl(postText(ticker, amount, quotedAt), origin + pagePath(ticker, amount));
  return (
    <a className="share" href={href} target="_blank" rel="noopener noreferrer">
      Share on X
    </a>
  );
}
