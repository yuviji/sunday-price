"use client";

import { useEffect, useState } from "react";
import { marketArt, marketHeadline, type MarketArt } from "@/lib/market.ts";
import { Art } from "../ui/Art.tsx";

const ALT: Record<MarketArt, string> = {
  open: "The stock exchange with its doors open",
  closed: "The stock exchange chained shut under a crescent moon",
  weekend: "The stock exchange shut, a newspaper on its steps",
};

/** The exchange still above the headline. The server's state first, then the browser's clock on mount and every minute, so it never goes stale. */
export function MarketHead({ initial, initialArt, className }: { initial: string; initialArt: MarketArt; className: string }) {
  const [text, setText] = useState(initial);
  const [art, setArt] = useState(initialArt);
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setText(marketHeadline(now));
      setArt(marketArt(now));
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  return (
    <>
      <Art name={`market-${art}`} slot="state" alt={ALT[art]} className="market-art" />
      <h1 className={className}>{text}</h1>
    </>
  );
}
