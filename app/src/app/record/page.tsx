// Weekend track record: for each stock, every recorded weekend's Sunday 1:00 PM PT price against Monday 6:30 AM PT's.
// Static: read from the replay archive at build time. Prices only, never what a sale would have paid.
import type { Metadata } from "next";
import { CREDIT, GT_CREDIT, NOT_FOR_US } from "@/lib/constants.ts";
import { allRecords, signedPct, signedUsd, type RecordWeekend, type TickerRecord } from "@/lib/record.ts";
import { MONDAY_LABEL, REPLAY_DEFAULT_AMOUNT, replayHref, SOURCE_LINE, STOCK_NAMES, SUNDAY_LABEL, weekendLong } from "@/lib/replay.ts";

export const metadata: Metadata = { title: "Sunday or Monday", description: "Every recorded weekend since June: did Sunday's on-chain price beat Monday's open?" };

const SKIP_TEXT = { no_monday: "no trade at 6:30 AM PT", stale_sunday: "Sunday's last trade over an hour early", stale_monday: "Monday's last trade over an hour early" } as const;

/** One bar per weekend, oldest first. Up: Monday 6:30 AM PT was higher than Sunday. A ring where the weekend isn't counted. */
function Strip({ r }: { r: TickerRecord }) {
  const n = r.weekends.length;
  const max = Math.max(2, ...r.weekends.map((w) => Math.abs(w.keepPct ?? 0)));
  const W = 100 / n;
  const label = (w: RecordWeekend) => `${weekendLong(w)}: ${w.keepPct === null ? `not counted, ${SKIP_TEXT[w.skip ?? "no_monday"]}` : `Monday ${signedPct(w.keepPct)} from Sunday`}`;
  return (
    <svg className="rec-strip" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`${r.ticker}, ${n} weekends, oldest first`}>
      <line x1="0" x2="100" y1="20" y2="20" className="rec-axis" />
      {r.weekends.map((w, i) => {
        const x = i * W + W / 2;
        if (w.keepPct === null) return <circle key={w.friday} cx={x} cy="20" r="0.9" className="rec-ring"><title>{label(w)}</title></circle>;
        const h = Math.max(0.6, (Math.abs(w.keepPct) / max) * 19);
        const up = w.keepPct > 0;
        return (
          <rect key={w.friday} x={x - W * 0.28} width={W * 0.56} y={up ? 20 - h : 20} height={h} className={up ? "rec-up" : "rec-down"}>
            <title>{label(w)}</title>
          </rect>
        );
      })}
    </svg>
  );
}

function Row({ r }: { r: TickerRecord }) {
  const skipped = r.weekends.length - r.counted;
  return (
    <li className="rec-row">
      <h2 className="rec-name">
        {STOCK_NAMES[r.ticker]} <span>{r.ticker}</span>
      </h2>
      <p className="rec-line">
        Selling Sunday beat Monday&apos;s open <b>{r.sundayWon} of {r.counted}</b> weekends.
      </p>
      <Strip r={r} />
      <dl className="rec-facts">
        {r.averageKeepOn1000 !== null && (
          <div>
            <dt>$1,000 kept, average</dt>
            <dd>{signedUsd(r.averageKeepOn1000)}</dd>
          </div>
        )}
        {r.best && r.best.keepPct !== null && (
          <div>
            <dt>Best to keep</dt>
            <dd>
              <a href={replayHref(r.ticker, r.best.friday, REPLAY_DEFAULT_AMOUNT)}>{weekendLong(r.best)}</a> {signedPct(r.best.keepPct)}
            </dd>
          </div>
        )}
        {r.worst && r.worst.keepPct !== null && (
          <div>
            <dt>Best to sell</dt>
            <dd>
              <a href={replayHref(r.ticker, r.worst.friday, REPLAY_DEFAULT_AMOUNT)}>{weekendLong(r.worst)}</a> {signedPct(r.worst.keepPct)}
            </dd>
          </div>
        )}
      </dl>
      {skipped > 0 && <p className="rec-skip">{skipped === 1 ? "1 weekend" : `${skipped} weekends`} not counted: a missing or stale price (rings on the strip).</p>}
    </li>
  );
}

export default function RecordPage() {
  const records = allRecords();
  return (
    <main className="page record">
      <header className="h-head">
        <h1 className="h-title">Sunday or Monday?</h1>
        <p className="h-sub">Every recorded weekend since June: Sunday 1:00 PM PT on-chain, against Monday&apos;s open at 6:30 AM PT. Bars up: keeping paid more.</p>
      </header>
      <ul className="rec-list">
        {records.map((r) => (
          <Row key={r.ticker} r={r} />
        ))}
      </ul>
      <section className="fine rec-fine">
        <p>
          {SUNDAY_LABEL}, against {MONDAY_LABEL}. These are on-chain prices, not sales: the pools keep no record of their depth, so nothing here says
          what selling would have paid back then. A weekend counts only when both prices traded within an hour of their time. Dollar figures are $1,000 held at
          Sunday&apos;s price; they include any change in the token&apos;s share multiplier inside the weekend.
        </p>
        <p>{SOURCE_LINE}</p>
      </section>
      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
