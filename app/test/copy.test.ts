import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CTA, PAGE_TITLE } from "../src/lib/constants.ts";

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
  assert.equal(CTA, "See what you'd get");
  assert.ok(CTA.split(" ").length <= 5);
  assert.equal(PAGE_TITLE, "What it sells for right now");
});

test("no product name, banned word or forecast in anything the page can show", () => {
  const banned = /sunday price|exit door|\bblinks?\b|\breceipts?\b|\btrap\b|\bsafe(ly)?\b|official close|fully closed|monday|\bfee\b|\bhaircut\b/i;
  for (const file of files(SRC)) {
    const hit = shownText(readFileSync(file, "utf8")).split("\n").find((line) => banned.test(line));
    assert.equal(hit, undefined, `${file}: ${hit}`);
  }
});
