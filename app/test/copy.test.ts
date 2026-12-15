import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CTA, PAGE_TITLE } from "../src/lib/constants.ts";
import { sellLabel } from "../src/lib/copy.ts";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(tsx?|css)$/.test(f) ? [join(dir, f)] : []));

/** String literals and JSX text only, so code comments may explain the rules. */
function shownText(source: string): string {
  const noComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
  const literals = noComments.match(/"[^"\n]*"|`[^`]*`|'[^'\n]*'/g) ?? [];
  const jsx = noComments.match(/>[^<>{}\n]+</g) ?? [];
  return [...literals, ...jsx].join("\n");
}

test("button label and page title are exact", () => {
  assert.equal(CTA, "Apply");
  assert.ok((CTA as string).split(" ").length <= 5);
  assert.equal(PAGE_TITLE, "What your stock sells for this weekend");
});

test("no product name, banned word or forecast in anything the page can show", () => {
  const banned = /sunday price|exit door|\bblinks?\b|\breceipts?\b|\btrap\b|\bsafe(ly)?\b|official close|fully closed|monday|\bfee\b|\bhaircut\b/i;
  // The weekend replay is a record of past Mondays (scope B flow 1), and /record counts them, so only their files may say Monday.
  const replayBanned = new RegExp(banned.source.replace("|monday", "").replace("|\\breceipts?\\b", ""), "i"); // its one quiet link to the sample receipt
  const isReplay = (file: string) => /[\\/](replay|record)(\.ts|[\\/])/.test(file);
  // The Monday receipt (flow 5) and the two quiet links to it may say Monday and receipt; the market-hours headline names the next open day.
  const receiptBanned = new RegExp(banned.source.replace("|\\breceipts?\\b", "").replace("|monday", ""), "i");
  const isReceipt = (file: string) => /[\\/]receipt[\\/]|lib[\\/](receipt|receipt-sample|monday|ticket|sale-tx|market)\.ts|answer-view\.tsx|decide-view\.tsx|dock\.tsx/.test(file);
  for (const file of files(SRC)) {
    const rule = isReplay(file) ? replayBanned : isReceipt(file) ? receiptBanned : banned;
    const hit = shownText(readFileSync(file, "utf8")).split("\n").find((line) => rule.test(line));
    assert.equal(hit, undefined, `${file}: ${hit}`);
  }
});

test("the replay never calls a price a sale, a fee or a cost", () => {
  const files_ = files(SRC).filter((f) => /[\\/]replay(\.ts|[\\/])/.test(f));
  assert.ok(files_.length >= 3, files_.join(", "));
  for (const file of files_) {
    const hit = shownText(readFileSync(file, "utf8")).split("\n").find((line) => /\bsold\b|\bcosts?\b|\bfees?\b|\bofficial\b|\bprofit|\bloss(es)?\b|\bforecast/i.test(line));
    assert.equal(hit, undefined, `${file}: ${hit}`);
  }
});

test("the figure's label: 'it' only when there is a Friday bag; otherwise the amount, as on the card", () => {
  assert.equal(sellLabel(true, 100), "sells for");
  assert.equal(sellLabel(true, 1_000_000), "sells for");
  assert.equal(sellLabel(false, 100), "$100 sells for");
  assert.equal(sellLabel(false, 1_000_000), "$1,000,000 sells for");
  assert.equal(sellLabel(false, 12.5), "$12.50 sells for");
});
