// Every xStock on Solana, deepest on-chain market first: CoinGecko's price and 24h move, GeckoTerminal's pool money and volume.
import type { Metadata } from "next";
import { CREDIT, GT_CREDIT, NOT_FOR_US } from "@/lib/constants.ts";
import { dayTime, usd, usdCompact } from "@/lib/format.ts";
import { signedPct } from "@/lib/record.ts";
import { cachedBoard, plainName, type BoardRow } from "@/lib/xstocks.ts";
import { Icon } from "../glyph.tsx";

export const metadata: Metadata = { title: "Every stock token on Solana", description: "Every xStock on Solana, ranked by the money in its pools." };
export const dynamic = "force-dynamic";

const money = (v: number | null) => (v === null ? "–" : usdCompact(v));

function Row({ r, rank }: { r: BoardRow; rank: number }) {
  return (
    <tr>
      <td className="b-rank">{rank}</td>
      <th scope="row">
        <a href={`/stocks/${encodeURIComponent(r.symbol)}`}>
          {r.image ? <img className="h-coin" src={r.image} alt="" width={22} height={22} loading={rank > 10 ? "lazy" : "eager"} /> : <span className="h-coin coin-empty" aria-hidden="true" />}
          <b>{r.symbol}</b> <span>{plainName(r.name)}</span>
        </a>
      </th>
      <td>{r.priceUsd === null ? "–" : usd(r.priceUsd)}</td>
      <td className={r.change24hPct !== null && r.change24hPct < 0 ? "b-down" : undefined}>{r.change24hPct === null ? "–" : signedPct(r.change24hPct)}</td>
      <td className="b-liq">{money(r.liquidityUsd)}</td>
      <td>{money(r.onchainVolume24hUsd)}</td>
    </tr>
  );
}

/** The long tail in two counts, from the same GeckoTerminal figures as the table. */
function Split({ rows }: { rows: BoardRow[] }) {
  const known = rows.filter((r) => r.liquidityUsd !== null);
  const deep = known.filter((r) => (r.liquidityUsd as number) >= 100_000).length;
  const thin = known.filter((r) => (r.liquidityUsd as number) < 1_000).length;
  return (
    <div className="b-split">
      <p>
        <b>{deep}</b> of {rows.length} have over $100,000 in their pools.
      </p>
      <p>
        <b>{thin}</b> have under $1,000.
      </p>
    </div>
  );
}

const TOP = 10;

function Table({ rows, from }: { rows: BoardRow[]; from: number }) {
  return (
    <div className="b-scroll">
      <table className="b-table">
        <thead>
          <tr>
            <th scope="col" className="b-rank"><span className="sr-only">Rank</span></th>
            <th scope="col">Stock</th>
            <th scope="col">Price</th>
            <th scope="col">24h</th>
            <th scope="col">In its pools</th>
            <th scope="col">Traded 24h</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <Row key={r.mint} r={r} rank={from + i + 1} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function StocksPage() {
  const board = await cachedBoard();
  return (
    <main className="page stocks">
      <header className="h-head">
        <h1 className="h-title">Every stock token on Solana</h1>
        <p className="h-sub">The less money in a pool, the more your own sale moves its price.</p>
      </header>

      {board.ok && <Split rows={board.rows} />}

      {!board.ok ? (
        <div className="verdict verdict-error">
          <p className="verdict-word">
            <Icon kind="offline" />
            No numbers right now
          </p>
          <p className="verdict-reason">CoinGecko didn&apos;t answer.</p>
          <a className="secondary button-link" href="/stocks">
            Try again
          </a>
        </div>
      ) : (
        <>
          <Table rows={board.rows.slice(0, TOP)} from={0} />
          {board.rows.length > TOP && (
            <details className="fine-print b-more">
              <summary>
                <h2>The other {board.rows.length - TOP}</h2>
              </summary>
              <Table rows={board.rows.slice(TOP)} from={TOP} />
            </details>
          )}
          <details className="fine-print">
            <summary>
              <h2>Where these numbers come from</h2>
            </summary>
            <div className="fine rec-fine">
              <p>
                Price and 24h: CoinGecko, per share, {dayTime(board.marketsAt)}. In its pools and Traded 24h: GeckoTerminal, all of the token&apos;s
                Solana pools{board.onchainAt ? `, ${dayTime(board.onchainAt)}` : ""}.
                {board.onchainMissing > 0 ? ` A dash: GeckoTerminal has no pool figures (${board.onchainMissing} tokens).` : ""}
              </p>
            </div>
          </details>
        </>
      )}
      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
