// Strings and identifiers shared with research/sunday-price/capture.py. test/constants.test.ts
// reads capture.py and fails if any of these drift from it.

export const CREDIT = "Data by CoinGecko API · Jupiter · xStocks";
export const GT_CREDIT = "On-chain data by GeckoTerminal";
/** Jupiter's licence credit, said plainly. Every page that shows a Jupiter figure prints "Jupiter" in its credit line. */
export const JUPITER_CREDIT = "Quotes: Jupiter";
/** The one credit line the pages print (designer SPEC §3.10). CREDIT and GT_CREDIT above stay as capture.py's data credits. */
export const PRICES_CREDIT = "Prices: CoinGecko";
export const TRADES_CREDIT = "Trades: GeckoTerminal";
export const COINGECKO_URL = "https://www.coingecko.com/en/api";
export const NOT_FOR_US = "Not for US persons.";
/** CREDIT as the pages print it: a plain sentence, no separators. */
export const CREDIT_TEXT = "Data by CoinGecko API, Jupiter and xStocks.";
export const CREDIT_LINES = [CREDIT, GT_CREDIT, JUPITER_CREDIT] as const;

/** The data files' Friday label, kept character for character with capture.py. Never rendered: pages print FRIDAY_LINE. */
export const FRIDAY_LABEL = "Friday · 1:00 PM PT · on-chain price";
/** What the pages print for the Friday reference: a plain phrase, no separators. */
export const FRIDAY_LINE = "Friday's on-chain price at 1:00 PM PT";
export const UNAVAILABLE = "Last close unavailable";
export const PRICE_MOVED = "Price moved since Friday";
export const CHIP_CLOSED = "Regular hours closed";
export const PAGE_TITLE = "What your stock sells for this weekend";
export const CTA = "Apply";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_DECIMALS = 6;
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
/** Every xStock mint has 8 decimals (verify.py: raw = floor(100 / raw_price * 1e8)). */
export const XSTOCK_DECIMALS = 8;
export const SLIPPAGE_BPS = 50;

export const TICKERS = ["NVDAx", "SPYx", "CRCLx", "TSLAx", "QQQx", "AAPLx"] as const;
export type Ticker = (typeof TICKERS)[number];

/** symbol: CoinGecko id and mint, as capture.py TOKENS. */
export const TOKENS: Record<Ticker, { cgId: string; mint: string }> = {
  NVDAx: { cgId: "nvidia-xstock", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh" },
  SPYx: { cgId: "sp500-xstock", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W" },
  CRCLx: { cgId: "circle-xstock", mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1" },
  TSLAx: { cgId: "tesla-xstock", mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB" },
  QQQx: { cgId: "nasdaq-xstock", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ" },
  AAPLx: { cgId: "apple-xstock", mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp" },
};

export const JUP_HOSTS = ["https://lite-api.jup.ag", "https://api.jup.ag"] as const;
export const CG = "https://api.coingecko.com/api/v3";
export const CG_PRO = "https://pro-api.coingecko.com/api/v3";
export const GT = "https://api.geckoterminal.com/api/v2/networks/solana";
export const PYTH_HERMES = "https://hermes.pyth.network/v2/price_feeds";
/** Pyth's NVDA feed, used only for its US-equity session clock (market_hours). Never a price. */
export const PYTH_SESSION_FEED = "b1073854ed24cbc755dc527418f52b7d271f6cc967bbf8d8129112b18860a593";
export const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
/**
 * The team's own sample wallet (its key is kept outside the repo). The sample basket's real sale transaction is
 * built for it. Empty when this was written (Dec 7), so Jupiter's simulation of that sale fails, and the page says so.
 */
export const SAMPLE_WALLET = "D91DXyM7vvqy2TmiGporooUAiz8HxSjdCEmSLdCRneJy";

export const MIN_AMOUNT = 1;
export const MAX_AMOUNT = 1_000_000;
export const DEFAULT_AMOUNT = 100;
export const STALE_AFTER_MS = 2 * 60_000;
export const CACHE_TTL_MS = 15_000;
export const FETCH_TIMEOUT_MS = 6_000;

export function isTicker(value: string): value is Ticker {
  return (TICKERS as readonly string[]).includes(value);
}
