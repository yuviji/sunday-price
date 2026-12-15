// Weekend track record: for each stock, every recorded weekend's Sunday 1:00 PM PT price against Monday 6:30 AM PT's.
// Static: read from the replay archive at build time. Prices only, never what a sale would have paid.
import type { Metadata } from "next";
import { Flip } from "../flip.tsx";
import { RecordChart } from "./record-chart.tsx";
import { usdAmount } from "@/lib/format.ts";
import { Art } from "../../ui/Art.tsx";
import { ButtonLink } from "../../ui/Button.tsx";
import { allRecords, signedPct, signedUsd, type TickerRecord } from "@/lib/record.ts";
import { MONDAY_LABEL, SOURCE_LINE, STOCK_NAMES, SUNDAY_LABEL, weekendName } from "@/lib/replay.ts";

export const metadata: Metadata = { title: "Sunday or Monday: every recorded weekend", description: "How often selling on Sunday beat waiting for Monday's open, stock by stock." };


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
          {r.counted === 0 ? (
            <>
              <Art name="empty-ledger" slot="spot" alt="A closed ledger with a pen resting on it" className="rec-empty-art" />
              <p className="t-stub">No weekend has both prices yet.</p>
            </>
          ) : (
            <>
              <p className="rec-count t-fig">
                {r.sundayWon} of {r.counted}
              </p>
              <p className="t-stub">weekends with both prices, Sunday beat Monday.</p>
            </>
          )}
          {r.weekends.length > r.counted && (
            <p className="t-small rec-missing">
              {r.weekends.length - r.counted} of {r.weekends.length} recorded weekends lack a clean price and are left out.
            </p>
          )}
        </>
      }
      back={
        <>
          <RecordChart
            ticker={r.ticker}
            points={r.weekends.map((w) => ({
              name: weekendName(w),
              kept: w.keepPct === null ? null : w.keepPct * 10,
              line: w.keepPct === null ? `${weekendName(w)}: not counted` : `${weekendName(w)}: keeping $1,000 ${w.keepPct >= 0 ? "made" : "lost"} ${usdAmount(Math.abs(w.keepPct * 10))}`,
            }))}
          />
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
                  {weekendName(r.best)}, {signedPct(r.best.keepPct)}
                </dd>
              </div>
            )}
            {r.worst && r.worst.keepPct !== null && (
              <div>
                <dt>Best to sell</dt>
                <dd>
                  {weekendName(r.worst)}, {signedPct(r.worst.keepPct)}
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
        <ButtonLink href={`/record?t=${next.ticker}`}>
          Next: {STOCK_NAMES[next.ticker]}
        </ButtonLink>
      </p>
      <details className="fine-print">
        <summary>
          <h2>How we count</h2>
        </summary>
        <div className="fine rec-fine">
          <p>Sunday 1:00 PM PT against Monday 6:30 AM PT, every weekend since June. Above the line: keeping paid more.</p>
          <p>
            {SUNDAY_LABEL}, against {MONDAY_LABEL}. Prices, not sales: the pools keep no record of their depth. A weekend counts when both prices traded
            within an hour of their time; the others are gaps in the line. Dollars are $1,000 held at Sunday&apos;s price, including any change in the token&apos;s share multiplier.
          </p>
          <p>{SOURCE_LINE}</p>
        </div>
      </details>
    </main>
  );
}
