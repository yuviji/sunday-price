import { COINGECKO_URL } from "@/lib/constants.ts";

type Source = "GeckoTerminal" | "Jupiter";

/** The one credit line, bottom right: "Prices: CoinGecko", plus the other sources the page's numbers come from. */
export function Credit({ also = [] }: { also?: Source[] }) {
  return (
    <p className="credit-line">
      Prices: <a href={COINGECKO_URL} target="_blank" rel="noopener">CoinGecko</a>
      {also.map((s) => `, ${s}`).join("")}
    </p>
  );
}
