import { COINGECKO_URL } from "@/lib/constants.ts";

/** The product's one credit line: 12px, muted, no underline, at the foot of the answer page. */
export function Credit() {
  return (
    <p className="credit-line">
      <a href={COINGECKO_URL} target="_blank" rel="noopener" data-credit="">Powered by CoinGecko</a>
    </p>
  );
}
