// Test helper: the committed Friday file with one name's candle removed, so the real rule rejects it.
import { FRIDAY_FILE, type OnchainFile } from "../src/lib/friday.ts";
import type { Ticker } from "../src/lib/constants.ts";

export function fileWithoutCandle(ticker: Ticker, file: OnchainFile = FRIDAY_FILE): OnchainFile {
  const row = file.tickers[ticker];
  return { ...file, tickers: { ...file.tickers, [ticker]: { ...row, candle: null, pass: false } } } as OnchainFile;
}
