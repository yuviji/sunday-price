// Every xStock on Solana, deepest on-chain market first: CoinGecko's price and 24h move, GeckoTerminal's pool money and volume.
import type { Metadata } from "next";
import { dayTime, usd, usdCompact } from "@/lib/format.ts";
import { signedPct } from "@/lib/record.ts";
import { cachedBoard, plainName, type BoardRow } from "@/lib/xstocks.ts";
import { Credit } from "../credit.tsx";

export async function generateMetadata(): Promise<Metadata> {
  const board = await cachedBoard();
  const n = board.ok ? board.rows.length : null;
  return { title: "Every stock token on Solana", description: n ? `${n} tokenized stocks on Solana, deepest pools first.` : "Tokenized stocks on Solana, deepest pools first." };
}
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
    <p className="b-split t-slip">
      {deep} have over $100,000 in their pools. {thin} have under $1,000.
    </p>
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
      <h1 className="t-head head">{board.ok ? `${board.rows.length} stocks that never close.` : "Stocks that never close."}</h1>

      {!board.ok ? (
        <div className="state-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="print state-art" src="/art/error-inkwell@2x.webp" width={140} height={140} alt="" aria-hidden="true" />
          <p className="t-stub">CoinGecko didn&rsquo;t answer.</p>
          <a className="btn small" href="/stocks">
            Try again
          </a>
        </div>
      ) : (
        <>
          <Table rows={board.rows.slice(0, TOP)} from={0} />
          {board.rows.length > TOP && (
            <details className="fine-print slip b-more">
              <summary>
                <h2>All {board.rows.length}</h2>
              </summary>
              <Split rows={board.rows} />
              <Table rows={board.rows} from={0} />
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
      <Credit also={["GeckoTerminal"]} />
    </main>
  );
}
