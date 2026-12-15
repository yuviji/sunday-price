import { COINGECKO_URL } from "@/lib/constants.ts";

/** The product's one credit line, centred at the foot of the answer page, above the dock. */
export function Credit() {
  return (
    <p className="credit-line">
      <a href={COINGECKO_URL} target="_blank" rel="noopener">Powered by CoinGecko</a>
    </p>
  );
}
