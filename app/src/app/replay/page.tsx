// Functional skeleton of the weekend replay (scope B flow 1). Static data, no wallet, no live calls.
// The designer builds the real view on top of replay.ts; this only proves the data and URL state.
import type { Metadata } from "next";
import Link from "next/link";
import { CREDIT, GT_CREDIT, TICKERS, type Ticker } from "@/lib/constants.ts";
import { NOT_FOR_US, parseReplayQuery, REPLAY_LABEL, replay, replayWeekends, SOURCE_LINE, weekendName } from "@/lib/replay.ts";

export const metadata: Metadata = { title: "Weekend replay" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function href(t: Ticker, w: string, a: string) {
  return `/replay?${new URLSearchParams({ t, w, a })}`;
}

export default async function ReplayPage({ searchParams }: Props) {
  const q = parseReplayQuery(await searchParams);
  const amountParam = q.amount.ok ? String(q.amount.amount) : q.amountText;
  const view = q.amount.ok ? replay(q.weekend, q.ticker, q.amount.amount) : null;
  const w = q.weekend;

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: 24 }}>
      <p>{REPLAY_LABEL}</p>
      {q.notice && <p role="status">{q.notice}</p>}

      <form method="get" action="/replay">
        <label>
          Stock{" "}
          <select name="t" defaultValue={q.ticker}>
            {TICKERS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>{" "}
        <label>
          Weekend{" "}
          <select name="w" defaultValue={w.friday}>
            {replayWeekends(q.ticker).map((x) => (
              <option key={x.friday} value={x.friday}>{weekendName(x)}</option>
            ))}
          </select>
        </label>{" "}
        <label>
          Amount on Friday ($){" "}
          <input name="a" inputMode="numeric" defaultValue={q.amountText} aria-invalid={!q.amount.ok} />
        </label>{" "}
        <button type="submit">Replay</button>
        {!q.amount.ok && <p role="alert">{q.amount.message}</p>}
      </form>

      <h1>
        {q.ticker}, {weekendName(w)}
      </h1>
      {w.market && <p>{w.market.note}</p>}

      <ol>
        {(view?.points ?? []).map((p) => (
          <li key={p.slot}>
            <div>{p.label}</div>
            <div>
              <strong>{p.dollarsText ?? p.note ?? ""}</strong>
              {p.pctVsFridayText && <> ({p.pctVsFridayText})</>}
            </div>
            {p.tradedLine && <div>{p.tradedLine}{p.stale ? " (over an hour before the anchor time)" : ""}</div>}
          </li>
        ))}
      </ol>
      {view?.status === "no_friday" && <p>No Friday price, so no Sunday or Monday figure.</p>}
      {w.coingeckoPass === false && <p>Marked: a point here is more than 1% outside CoinGecko&apos;s hourly prices.</p>}
      {w.multiplierStepPct !== null && <p>The share multiplier changed by {w.multiplierStepPct.toFixed(3)}% inside this weekend.</p>}

      <h2>Weekends</h2>
      <ul>
        {replayWeekends(q.ticker).map((x) => (
          <li key={x.friday}>
            <Link href={href(q.ticker, x.friday, amountParam)} aria-current={x.friday === w.friday ? "page" : undefined}>
              {weekendName(x)}
            </Link>
            {!x.fridayPoint && " · Last close unavailable"}
            {x.market && ` · ${x.market.kind === "closed" ? "holiday" : "half day"}`}
          </li>
        ))}
      </ul>

      <footer>
        <p>{SOURCE_LINE}</p>
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
        <p>
          <Link href="/NVDAx">What a stock token sells for right now</Link>
        </p>
      </footer>
    </main>
  );
}
