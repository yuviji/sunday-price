import assert from "node:assert/strict";
import { test } from "node:test";
import type { HttpResult } from "../src/lib/http.ts";
import { fetchMonday, gradingPoint, mondayFromReply, mondayOutcome, mondayPool, mondayUrl, mondayWideUrl, resetMondayCache, SETTLED_AFTER_S, valueUsd } from "../src/lib/monday.ts";

const utc = (iso: string) => Date.parse(iso) / 1000;
const reply = (rows: unknown[] | null, status = 200): HttpResult => ({ status, json: rows ? { data: { attributes: { ohlcv_list: rows } } } : null, text: "", error: rows ? null : "boom", at: "2026-12-07T14:40:00Z" });

test("the grading point is the first Monday 6:30 AM PT strictly after the quote", () => {
  const mon = utc("2026-12-07T14:30:00Z"); // 6:30 AM PST
  assert.equal(gradingPoint(utc("2026-12-04T21:00:00Z")), mon, "Friday 1:00 PM PT");
  assert.equal(gradingPoint(utc("2026-12-05T20:00:00Z")), mon, "Saturday");
  assert.equal(gradingPoint(1796592274), mon, "Sunday Dec 6, 1:24:34 PM PT, the film's NVDAx quote");
  assert.equal(gradingPoint(utc("2026-12-07T14:29:59Z")), mon, "Monday one second before 6:30");
  assert.equal(gradingPoint(mon), utc("2026-12-14T14:30:00Z"), "exactly 6:30:00 grades the next Monday");
  assert.equal(gradingPoint(utc("2026-12-07T14:31:00Z")), utc("2026-12-14T14:30:00Z"), "Monday after 6:30");
  assert.equal(gradingPoint(utc("2026-12-08T18:00:00Z")), utc("2026-12-14T14:30:00Z"), "Tuesday");
});

test("the grading point follows Pacific time across both clock changes", () => {
  // Spring forward Sun Mar 14 2027: Monday 6:30 is PDT, 13:30Z.
  assert.equal(gradingPoint(utc("2027-03-13T20:00:00Z")), utc("2027-03-15T13:30:00Z"));
  assert.equal(gradingPoint(utc("2027-03-14T12:00:00Z")), utc("2027-03-15T13:30:00Z"));
  // A quote the Monday before the change still grades the Monday after it, at the new offset.
  assert.equal(gradingPoint(utc("2027-03-08T14:31:00Z")), utc("2027-03-15T13:30:00Z"));
  // Fall back Sun Nov 7 2027: Monday 6:30 is PST again, 14:30Z.
  assert.equal(gradingPoint(utc("2027-11-05T20:00:00Z")), utc("2027-11-08T14:30:00Z"));
  assert.equal(gradingPoint(utc("2027-11-07T10:00:00Z")), utc("2027-11-08T14:30:00Z"));
  // A UTC Sunday evening is still PT Sunday: 11 PM PT Sun Dec 6 is Mon 07:00Z.
  assert.equal(gradingPoint(utc("2026-12-07T07:00:00Z")), utc("2026-12-07T14:30:00Z"));
});

test("the candle that OPENS at the grading point is the Monday point, per raw token, as derive.py reads it", () => {
  const point = utc("2026-12-07T14:30:00Z");
  const rows = [
    [point + 120, 1, 1, 1, 9.9, 5],
    [point + 60, 1, 1, 1, 9.8, 5],
    [point, 150.1, 151, 149, 150.5, 1234.5],
    [point - 60, 1, 1, 1, 9.7, 5],
  ];
  const out = mondayFromReply("POOL", point, reply(rows));
  assert.equal(out.kind, "ok");
  if (out.kind === "ok") assert.deepEqual(out.point, { openedAt: point, usdPerRawToken: 150.5, volumeUsd: 1234.5, pool: "POOL" });
});

test("no trade in the 6:30 minute is no point: missing, wrong minute, or no volume; never filled from a neighbour", () => {
  const point = utc("2026-12-07T14:30:00Z");
  assert.equal(mondayFromReply("P", point, reply([])).kind, "not_yet", "an empty reply may only be lagging");
  assert.equal(mondayFromReply("P", point, reply([[point - 60, 1, 1, 1, 150, 9]])).kind, "not_yet", "nothing at or after the minute yet");
  assert.equal(mondayFromReply("P", point, reply([[point - 60, 1, 1, 1, 150, 9], [point + 60, 1, 1, 1, 151, 9]])).kind, "no_trade", "a later candle exists but none opens at the minute");
  assert.equal(mondayFromReply("P", point, reply([[point, 1, 1, 1, 150, 0], [point + 60, 1, 1, 1, 150, 3]])).kind, "no_trade", "a zero-volume candle is no trade");
  assert.equal(mondayFromReply("P", point, reply([[point + 1, 1, 1, 1, 150, 9]])).kind, "no_trade", "a candle must open on the minute");
});

test("a failed call is failed, not no trade", () => {
  const point = utc("2026-12-07T14:30:00Z");
  assert.equal(mondayFromReply("P", point, reply(null, 429)).kind, "failed");
  assert.equal(mondayFromReply("P", point, { status: 200, json: { data: {} }, text: "", error: null, at: "" }).kind, "failed");
});

test("the fetch asks GeckoTerminal's deep pool for the minutes around the open, keylessly", async () => {
  const point = utc("2026-12-07T14:30:00Z");
  const urls: string[] = [];
  const out = await fetchMonday("NVDAx", point, async (url) => {
    urls.push(url);
    return reply([[point, 1, 1, 1, 150, 9]]);
  });
  assert.equal(out.kind, "ok");
  assert.equal(mondayPool("NVDAx"), "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6");
  assert.deepEqual(urls, [mondayUrl("49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6", point)]);
  assert.match(urls[0], /\/pools\/49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6\/ohlcv\/minute\?aggregate=1&before_timestamp=\d+&limit=5&currency=usd&token=base$/);
  assert.equal(new URL(urls[0]).searchParams.get("before_timestamp"), String(point + 180), "the 6:30 candle is not the page's edge copy");
  assert.equal((await fetchMonday("NVDAx", point, async () => { throw new Error("offline"); })).kind, "failed");
});

test("a finished Monday minute is asked once; an error or a candle still settling is asked again", async () => {
  resetMondayCache();
  const point = utc("2026-12-07T14:30:00Z");
  let calls = 0;
  const ok = async () => (calls++, reply([[point, 1, 1, 1, 150, 9]]));
  await mondayOutcome("NVDAx", point, point + 60, ok);
  await mondayOutcome("NVDAx", point, point + 120, ok);
  assert.equal(calls, 2, "within ten minutes of the candle, nothing is remembered");
  await mondayOutcome("NVDAx", point, point + SETTLED_AFTER_S, ok);
  await mondayOutcome("NVDAx", point, point + SETTLED_AFTER_S + 1, ok);
  assert.equal(calls, 3, "after that it is remembered");
  resetMondayCache();
  calls = 0;
  const bad = async () => (calls++, reply(null, 500));
  await mondayOutcome("SPYx", point, point + 7200, bad);
  await mondayOutcome("SPYx", point, point + 7200, bad);
  assert.equal(calls, 2, "a failure is never remembered");
  resetMondayCache();
  calls = 0;
  const lagging = async () => (calls++, reply([[point - 60, 1, 1, 1, 150, 9]]));
  assert.equal((await mondayOutcome("SPYx", point, point + 7200, lagging)).kind, "not_yet");
  await mondayOutcome("SPYx", point, point + 7200, lagging);
  assert.equal(calls, 4, "a reply with no later candle, even in the wide window, is never remembered as no trade");
  resetMondayCache();
});

test("value: raw tokens over 10^8 times USD per raw token, as the Friday value is worked out", () => {
  assert.ok(Math.abs(valueUsd(717497083n, 150) - 1076.2456245) < 1e-6);
});

test("a thin name that skips the first minutes is no trade once a wider ask finds a later candle, and that is remembered", async () => {
  resetMondayCache();
  const point = utc("2026-12-07T14:30:00Z");
  const urls: string[] = [];
  // As on Mon Dec 7: SPYx traded at -6..-2 and then not again until +3; AAPLx skipped +2. Here the name skips 6:30 to 6:32.
  const thin = async (url: string) => {
    urls.push(url);
    return reply(url.includes("limit=5&") ? [[point - 60, 1, 1, 1, 150, 9]] : [[point + 180, 1, 1, 1, 151, 9], [point - 60, 1, 1, 1, 150, 9]]);
  };
  const now = point + 1800;
  assert.equal((await mondayOutcome("SPYx", point, now, thin)).kind, "no_trade");
  assert.equal(urls.length, 2);
  assert.equal(new URL(urls[1]).searchParams.get("before_timestamp"), String(now), "the wide window ends at now when that is before 7:30 AM PT");
  await mondayOutcome("SPYx", point, now + 5, thin);
  assert.equal(urls.length, 2, "cached");
  resetMondayCache();
});

test("the wide window ends at 7:30 AM PT at the latest", () => {
  const point = utc("2026-12-07T14:30:00Z");
  assert.equal(new URL(mondayWideUrl("P", point, point + 86400)).searchParams.get("before_timestamp"), String(point + 3600));
  assert.ok(Number(new URL(mondayWideUrl("P", point, point + 86400)).searchParams.get("limit")) >= 61);
});

test("nothing later even in the wide window stays not yet and is asked again; under ten minutes past, no wide ask", async () => {
  resetMondayCache();
  const point = utc("2026-12-07T14:30:00Z");
  let calls = 0;
  const quiet = async () => (calls++, reply([[point - 60, 1, 1, 1, 150, 9]]));
  assert.equal((await mondayOutcome("AAPLx", point, point + 7200, quiet)).kind, "not_yet");
  assert.equal(calls, 2, "narrow then wide");
  await mondayOutcome("AAPLx", point, point + 7200, quiet);
  assert.equal(calls, 4, "not remembered");
  calls = 0;
  assert.equal((await mondayOutcome("AAPLx", point, point + SETTLED_AFTER_S - 1, quiet)).kind, "not_yet");
  assert.equal(calls, 1, "too soon to ask wider");
  const wideFails = async (url: string) => (url.includes("limit=5&") ? reply([]) : reply(null, 500));
  assert.equal((await mondayOutcome("AAPLx", point, point + 7200, wideFails)).kind, "not_yet", "a failed wide ask leaves it not yet");
  resetMondayCache();
});
