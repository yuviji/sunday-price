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

test("Jupiter licence credit shows on the Jupiter-data pages and not on the replay, the record, the board or the card", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  // Every page prints one credit line through <Credit also={[...]} />; "Jupiter" is listed wherever a Jupiter figure shows.
  const jupiter = ["../src/app/[ticker]/answer-view.tsx", "../src/app/holdings/page.tsx", "../src/app/holdings/[ticker]/decide-view.tsx", "../src/app/stocks/[symbol]/page.tsx", "../src/app/receipt/receipt-view.tsx"];
  for (const f of jupiter) assert.match(read(f), /<Credit also=\{\[[^\]]*"Jupiter"[^\]]*\]\} \/>/, f);
  for (const f of ["../src/app/replay/replay-view.tsx", "../src/app/record/page.tsx", "../src/app/stocks/page.tsx"]) {
    assert.match(read(f), /<Credit /, f);
    assert.doesNotMatch(read(f), /JUPITER_CREDIT|CREDIT_LINES|"Jupiter"\]/, f);
  }
  assert.match(read("../src/app/credit.tsx"), /https:\/\/www\.coingecko\.com\/en\/api|COINGECKO_URL/);
  assert.doesNotMatch(read("../src/lib/card-image.ts"), /JUPITER_CREDIT|CREDIT_LINES/);
  // Not for US persons: the decide screen only (spec 4c), plus the Action's own description.
  assert.match(read("../src/app/holdings/[ticker]/decide-view.tsx"), /Not for US persons\./);
  assert.doesNotMatch(read("../src/app/[ticker]/answer-view.tsx"), /NOT_FOR_US|Not for US persons/);
});
