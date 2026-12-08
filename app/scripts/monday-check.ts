// Prints the live Monday 6:30 AM PT point (the receipt engine's own code, against GeckoTerminal) for all six names, to
// compare with data/weekend-history/derive.py once that weekend is archived.
//   node scripts/monday-check.ts [quote-time-unix]     (default: the Sun Dec 6 film quote, so Mon Dec 7, 6:30 AM PT)
import { TICKERS } from "../src/lib/constants.ts";
import { fetchMonday, gradingPoint, valueUsd } from "../src/lib/monday.ts";

const at = Number(process.argv[2] ?? 1796592274);
const point = gradingPoint(at);
const pt = (s: number) => new Date(s * 1000).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hourCycle: "h23", dateStyle: "medium", timeStyle: "medium" });
console.log(`grading point ${point} = ${new Date(point * 1000).toISOString()} = ${pt(point)} PT\n`);
for (const ticker of TICKERS) {
  let out = await fetchMonday(ticker, point, undefined, Math.floor(Date.now() / 1000));
  for (let wait = 8000; out.kind === "failed" && /429/.test(out.detail) && wait <= 32000; wait *= 2) {
    await new Promise((r) => setTimeout(r, wait));
    out = await fetchMonday(ticker, point, undefined, Math.floor(Date.now() / 1000));
  }
  if (out.kind === "ok") {
    const p = out.point;
    console.log(`${ticker}  pool ${p.pool}  candle opens ${new Date(p.openedAt * 1000).toISOString()}  close ${p.usdPerRawToken} USD per raw token  volume $${p.volumeUsd}`);
    if (ticker === "NVDAx") console.log(`  717497083 raw NVDAx = $${valueUsd(717497083n, p.usdPerRawToken)}`);
  } else {
    console.log(`${ticker}  ${out.kind}${"detail" in out ? `: ${out.detail}` : ""}${"pool" in out ? `  pool ${out.pool}` : ""}`);
  }
  await new Promise((r) => setTimeout(r, 6000));
}
