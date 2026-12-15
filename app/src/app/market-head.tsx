"use client";

import { useEffect, useState } from "react";
import { marketHeadline } from "@/lib/market.ts";

/** The server's headline first, then the browser's clock on mount and every minute, so it never goes stale. */
export function MarketHead({ initial, className }: { initial: string; className: string }) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const tick = () => setText(marketHeadline(Date.now()));
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  return <h1 className={className}>{text}</h1>;
}
