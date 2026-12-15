// Weekend track record: for each stock, every recorded weekend's Sunday 1:00 PM PT price against Monday 6:30 AM PT's.
// Static: read from the replay archive at build time. Prices only, never what a sale would have paid.
import type { Metadata } from "next";
import { Flip } from "../flip.tsx";
import { allRecords, signedPct, signedUsd, type RecordWeekend, type TickerRecord } from "@/lib/record.ts";
import { MONDAY_LABEL, REPLAY_DEFAULT_AMOUNT, replayHref, SOURCE_LINE, STOCK_NAMES, SUNDAY_LABEL, weekendLong } from "@/lib/replay.ts";

export const metadata: Metadata = { title: "Sunday or Monday: every recorded weekend", description: "How often selling on Sunday beat waiting for Monday's open, stock by stock." };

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

/** One tally card: the count on the front; the strip and the best weekends on its back, one tap away. */
function Card({ r }: { r: TickerRecord }) {
  return (
    <Flip
      className="rec-flip is-natural"
      faceClassName="ticket rec-card"
      frontLabel={`Flip for ${r.ticker}'s weekends`}
      backLabel="Flip back to the count"
      front={
        <>
          <h2 className="rec-name">
            {STOCK_NAMES[r.ticker]} <span>{r.ticker}</span>
          </h2>
          <p className="rec-count t-fig">
            {r.sundayWon} of {r.counted}
          </p>
          <p className="t-stub">weekends with both prices, Sunday beat Monday.</p>
          {r.weekends.length > r.counted && (
            <p className="t-small rec-missing">
              {r.weekends.length - r.counted} of {r.weekends.length} recorded weekends lack a clean price and are left out.
            </p>
          )}
        </>
      }
      back={
        <>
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
        </>
      }
    />
  );
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function RecordPage({ searchParams }: Props) {
  const records = allRecords();
  const q = await searchParams;
  const t = Array.isArray(q.t) ? q.t[0] : q.t;
  const i = Math.max(0, records.findIndex((r) => r.ticker === t));
  const r = records[i];
  const next = records[(i + 1) % records.length];
  return (
    <main className="page record">
      <h1 className="t-head head">Sell Sunday, or wait for Monday?</h1>
      <Card key={r.ticker} r={r} />
      <p className="next-links">
        <a className="link" href={`/record?t=${next.ticker}`}>
          Next: {STOCK_NAMES[next.ticker]}
        </a>
      </p>
      <details className="fine-print">
        <summary>
          <h2>How we count</h2>
        </summary>
        <div className="fine rec-fine">
          <p>Sunday 1:00 PM PT against Monday 6:30 AM PT, every weekend since June. Bar up: keeping paid more.</p>
          <p>
            {SUNDAY_LABEL}, against {MONDAY_LABEL}. Prices, not sales: the pools keep no record of their depth. A weekend counts when both prices traded
            within an hour of their time; the others are rings on the strip. Dollars are $1,000 held at Sunday&apos;s price, including any change in the token&apos;s share multiplier.
          </p>
          <p>{SOURCE_LINE}</p>
        </div>
      </details>
    </main>
  );
}
