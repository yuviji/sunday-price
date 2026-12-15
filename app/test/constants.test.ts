import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CREDIT, CREDIT_LINES, FRIDAY_LABEL, GT_CREDIT, JUP_HOSTS, JUPITER_CREDIT, PYTH_SESSION_FEED, SLIPPAGE_BPS, TICKERS, TOKENS, USDC_MINT } from "../src/lib/constants.ts";
import { FRIDAY_FILE } from "../src/lib/friday.ts";

const capture = readFileSync(fileURLToPath(new URL("../../research/sunday-price/capture.py", import.meta.url)), "utf8");
const pyString = (name: string) => {
  const m = new RegExp(`^${name} = "([^"]*)"`, "m").exec(capture);
  assert.ok(m, `${name} not found in capture.py`);
  return m[1];
};

test("credit lines equal capture.py CREDIT and GT_CREDIT, character for character", () => {
  assert.equal(CREDIT, pyString("CREDIT"));
  assert.equal(GT_CREDIT, pyString("GT_CREDIT"));
  assert.equal(CREDIT, "Data by CoinGecko API · Jupiter · xStocks");
  assert.equal(GT_CREDIT, "On-chain data by GeckoTerminal");
  assert.deepEqual([...CREDIT_LINES], [CREDIT, GT_CREDIT, JUPITER_CREDIT]);
  assert.equal(JUPITER_CREDIT, "Quotes: Jupiter");
  assert.doesNotMatch(JUPITER_CREDIT, /Powered by/);
  assert.equal(FRIDAY_FILE.credit, CREDIT);
  assert.equal(FRIDAY_FILE.onchain_credit, GT_CREDIT);
});

test("Friday label equals capture.py ONCHAIN_LABEL", () => {
  assert.equal(FRIDAY_LABEL, pyString("ONCHAIN_LABEL"));
});

test("mints, CoinGecko ids, USDC, Jupiter hosts and the Pyth feed match capture.py", () => {
  for (const t of TICKERS) {
    assert.match(capture, new RegExp(`"${t}": \\("${TOKENS[t].cgId}", "${TOKENS[t].mint}"\\)`), t);
    assert.equal(FRIDAY_FILE.tickers[t]?.mint, TOKENS[t].mint, t);
  }
  assert.match(capture, new RegExp(`USDC, USDC_DECIMALS = "${USDC_MINT}", 6`));
  assert.match(capture, new RegExp(`JUP_HOSTS = \\("${JUP_HOSTS[0]}", "${JUP_HOSTS[1]}"\\)`));
  assert.match(capture, new RegExp(`"slippageBps": ${SLIPPAGE_BPS}`));
  assert.ok(capture.includes(PYTH_SESSION_FEED));
});

test("the product has one credit line, Powered by CoinGecko, on the answer page only", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  const credit = read("../src/app/credit.tsx");
  assert.match(credit, /Powered by CoinGecko/);
  assert.match(credit, /COINGECKO_URL/);
  assert.doesNotMatch(credit, /Prices:|Jupiter|GeckoTerminal/);
  assert.match(read("../src/app/[ticker]/answer-view.tsx"), /<Credit \/>/);
  const others = ["../src/app/holdings/page.tsx", "../src/app/holdings/[ticker]/decide-view.tsx", "../src/app/stocks/[symbol]/page.tsx", "../src/app/receipt/receipt-view.tsx", "../src/app/replay/replay-view.tsx", "../src/app/record/page.tsx", "../src/app/stocks/page.tsx"];
  for (const f of others) assert.doesNotMatch(read(f), /<Credit|JUPITER_CREDIT|TRADES_CREDIT|PRICES_CREDIT/, f);
  assert.doesNotMatch(read("../src/lib/card-image.ts"), /JUPITER_CREDIT|CREDIT_LINES/);
  // Not for US persons: the decide screen only (spec 4c), plus the Action's own description.
  assert.match(read("../src/app/holdings/[ticker]/decide-view.tsx"), /Not for US persons\./);
  assert.doesNotMatch(read("../src/app/[ticker]/answer-view.tsx"), /NOT_FOR_US|Not for US persons/);
});
