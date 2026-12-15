import { test } from "node:test";
import assert from "node:assert/strict";
import { marketArt, marketHeadline, marketState } from "../src/lib/market.ts";

const et = (iso: string) => Date.parse(iso); // ISO with an explicit ET offset

test("weekend: closed till Monday", () => {
  assert.equal(marketHeadline(et("2026-12-12T11:00:00-05:00")), "Wall Street is closed till Monday.");
  assert.equal(marketHeadline(et("2026-12-11T16:00:00-05:00")), "Wall Street is closed till Monday.");
});

test("weeknight and before the open: closed till 9:30 AM", () => {
  assert.equal(marketHeadline(et("2026-12-15T20:00:00-05:00")), "Wall Street is closed till 9:30 AM.");
  assert.equal(marketHeadline(et("2026-12-16T09:29:00-05:00")), "Wall Street is closed till 9:30 AM.");
  assert.equal(marketState(et("2026-12-16T09:29:00-05:00")).kind, "closed");
});

test("open: till 4 PM, or the early close", () => {
  assert.equal(marketHeadline(et("2026-12-15T09:30:00-05:00")), "Wall Street is open till 4 PM.");
  assert.equal(marketHeadline(et("2026-12-15T15:59:00-05:00")), "Wall Street is open till 4 PM.");
  assert.equal(marketHeadline(et("2026-12-24T12:00:00-05:00")), "Wall Street is open till 1 PM.");
  assert.equal(marketHeadline(et("2026-12-24T13:30:00-05:00")), "Wall Street is closed till Monday.");
});

test("holidays move the next open", () => {
  // Christmas Friday 2026: Thursday night skips to Monday.
  assert.equal(marketHeadline(et("2026-12-25T10:00:00-05:00")), "Wall Street is closed till Monday.");
  // Thanksgiving Thursday: next open is Friday.
  assert.equal(marketHeadline(et("2026-11-26T10:00:00-05:00")), "Wall Street is closed till Friday, Nov 27.");
  assert.equal(marketHeadline(et("2026-11-25T17:00:00-05:00")), "Wall Street is closed till Friday, Nov 27.");
  // MLK Monday 2027: the weekend runs to Tuesday.
  assert.equal(marketHeadline(et("2027-01-16T12:00:00-05:00")), "Wall Street is closed till Tuesday.");
  // Summer time: 9:30 AM EDT.
  assert.equal(marketHeadline(et("2027-07-06T09:45:00-04:00")), "Wall Street is open till 4 PM.");
});

test("the exchange art follows the headline's state", () => {
  assert.equal(marketArt(et("2026-12-15T09:30:00-05:00")), "open");
  assert.equal(marketArt(et("2026-12-15T20:00:00-05:00")), "closed");
  assert.equal(marketArt(et("2026-12-16T09:29:00-05:00")), "closed");
  assert.equal(marketArt(et("2026-12-12T11:00:00-05:00")), "weekend");
  assert.equal(marketArt(et("2026-12-11T16:00:00-05:00")), "weekend");
  assert.equal(marketArt(et("2027-01-16T12:00:00-05:00")), "weekend");
});
