// The adopted Friday rule for an onchain-reference/v1 file, for the card renderer. Node 18+, no dependencies.
//
//   node data/friday-backfill/onchain_rule.mjs [data/friday-backfill/onchain-reference.v1.json]
//
// Prints a verdict per name and exits 1 if any recorded `pass` disagrees with the rule.
// Import evaluateOnchainTicker / assertOnchainReference in place of the versions that need a same-minute second source.
// The second source is a quality caveat: it never decides whether a name passes.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const LABEL = "Friday · 1:00 PM PT · on-chain price";
export const UNAVAILABLE = "Last close unavailable";
const MINUTE = 60_000;
const WINDOW = 5 * MINUTE;

export function evaluateOnchainTicker(file, ticker) {
  const row = file.tickers?.[ticker];
  const fail = (reason) => ({ ticker, ok: false, reason, price_usd_per_ui_share: null, candle_start_pt: null });
  const bell = Date.parse(file.bell_pt);
  if (!Number.isFinite(bell)) return fail("file has no usable bell_pt");
  if (!row?.candle) return fail("no on-chain candle recorded");
  const c = row.candle;
  if (c.forward_filled !== false) return fail("forward_filled is not false");
  if (!(c.volume_usd > 0)) return fail("no volume in that minute (empty interval)");
  const start = Date.parse(c.start_pt);
  const end = Date.parse(c.end_pt);
  if (!Number.isFinite(start) || end - start !== MINUTE) return fail("not a 1-minute candle");
  if (start % MINUTE !== 0) return fail("candle does not start on a whole minute");
  if (start < bell - WINDOW || end > bell) return fail("candle is outside 12:55:00–13:00:00 PT");
  const m = row.scaled_ui_amount?.multiplier_used;
  if (!(m > 0)) return fail("missing scaled_ui_amount.multiplier_used");
  if (!(c.close_usd_per_raw_token > 0)) return fail("candle has no price");
  const ui = c.close_usd_per_raw_token / m;
  if (typeof row.price_usd_per_ui_share === "number" && Math.abs(row.price_usd_per_ui_share - ui) > 1e-12 * ui) {
    return fail("price_usd_per_ui_share is not close_usd_per_raw_token / multiplier_used");
  }
  return { ticker, ok: true, reason: null, price_usd_per_ui_share: ui, candle_start_pt: c.start_pt };
}

export function assertOnchainReference(file) {
  if (file.schema !== "onchain-reference/v1") throw new Error(`schema must be onchain-reference/v1, got ${file.schema}`);
  if (file.label !== LABEL) throw new Error(`label must be exactly "${LABEL}", got "${file.label}"`);
  if (/\b(close|closed|closing|official)\b/i.test(file.label)) throw new Error("label must not say close or official");
  for (const ticker of Object.keys(file.tickers)) {
    const ev = evaluateOnchainTicker(file, ticker);
    if (file.tickers[ticker].pass !== ev.ok) {
      throw new Error(`${ticker}: file says pass=${file.tickers[ticker].pass}, rule says ${ev.ok}${ev.reason ? ` (${ev.reason})` : ""}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2] ?? new URL("./onchain-reference.v1.json", import.meta.url);
  const file = JSON.parse(readFileSync(path, "utf8"));
  let bad = 0;
  for (const ticker of Object.keys(file.tickers)) {
    const ev = evaluateOnchainTicker(file, ticker);
    const second = file.tickers[ticker].second_source;
    const caveat = second ? `  second pool ${second.start_pt?.slice(11, 16)} PT, same minute ${second.same_minute}` : "";
    if (file.tickers[ticker].pass !== ev.ok) bad += 1;
    console.log(`${ticker.padEnd(6)} ${ev.ok ? `${ev.candle_start_pt.slice(11, 16)} PT  $${ev.price_usd_per_ui_share}` : `${UNAVAILABLE}: ${ev.reason}`}${caveat}`);
  }
  try {
    assertOnchainReference(file);
    console.log(`OK: "${file.label}"`);
  } catch (err) {
    console.error(err.message);
    bad += 1;
  }
  process.exit(bad ? 1 : 0);
}
