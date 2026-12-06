import assert from "node:assert/strict";
import { test } from "node:test";
import { figureEm } from "../src/lib/figure.ts";

test("figure width matches what Chrome measured for whole strings", () => {
  assert.equal(figureEm("$96.34"), 3.456);
  assert.equal(figureEm("$999.59"), 4.108);
  assert.equal(figureEm("$1,001.66"), 4.699);
});

test("a narrow figure is narrower than a wide one with the same character count", () => {
  assert.ok(figureEm("$11.11") < figureEm("$00.00"));
});
