// Every xStock on Solana, deepest on-chain market first: CoinGecko's price and 24h move, GeckoTerminal's pool money and volume.
import type { Metadata } from "next";
import { dayTime, usdCompact } from "@/lib/format.ts";
import { count, price } from "../../ui/fmt.ts";
import { ButtonLink } from "../../ui/Button.tsx";
import { cachedBoard, plainName, type BoardRow } from "@/lib/xstocks.ts";

export async function generateMetadata(): Promise<Metadata> {
  const board = await cachedBoard();
  const n = board.ok ? board.rows.length : null;
  return { title: "Every stock token on Solana", description: n ? `${n} tokenized stocks on Solana, deepest pools first.` : "Tokenized stocks on Solana, deepest pools first." };
}
export const dynamic = "force-dynamic";

/** Money in the pools, said plainly: nothing is "No market", a few hundred dollars is "Under $1K". */
function money(v: number | null) {
  if (v === null) return "–";
  if (v < 1) return <span className="b-none">No market</span>;
  if (v < 1_000) return "Under $1K";
  return usdCompact(v);
}

function Row({ r }: { r: BoardRow }) {
  return (
    <tr>
      <th scope="row">
        <a href={`/stocks/${encodeURIComponent(r.symbol)}`}>
          <b>{r.symbol}</b> <span>{plainName(r.name)}</span>
        </a>
      </th>
      <td>{r.priceUsd === null ? "–" : price(r.priceUsd)}</td>
      <td className="b-liq">{money(r.liquidityUsd)}</td>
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
      {count(deep)} have over $100K in their pools. {count(thin)} have under $1K.
    </p>
  );
}

const TOP = 10;

/** The wall: one sheet, one row per stock, deepest pools first. */
function Table({ rows }: { rows: BoardRow[] }) {
  return (
    <table className="b-table">
      <thead>
        <tr>
          <th scope="col">Stock</th>
          <th scope="col">Price</th>
          <th scope="col">Ready to buy</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <Row key={r.mint} r={r} />
        ))}
      </tbody>
    </table>
  );
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function StocksPage({ searchParams }: Props) {
  const board = await cachedBoard();
  const all = (await searchParams).all === "1";
  return (
    <main className="page stocks">
      <h1 className="t-head head">{board.ok ? `${board.rows.length} stocks that never close.` : "Stocks that never close."}</h1>

      {!board.ok ? (
        <div className="state-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="print state-art" src="/art/error-inkwell@2x.webp" width={140} height={140} alt="" aria-hidden="true" />
          <p className="t-stub">Prices didn&rsquo;t load.</p>
          <ButtonLink variant="primary" href="/stocks">
            Try again
          </ButtonLink>
        </div>
      ) : (
        <>
          <Table rows={all ? board.rows : board.rows.slice(0, TOP)} />
          {!all && board.rows.length > TOP && (
            <p className="next-links">
              <ButtonLink href="/stocks?all=1">
                All {board.rows.length}
              </ButtonLink>
            </p>
          )}
          <details className="fine-print">
            <summary>
              <h2>Where these numbers come from</h2>
            </summary>
            <div className="fine rec-fine">
              <Split rows={board.rows} />
              <p>
                Price: CoinGecko, per share, {dayTime(board.marketsAt)}. In its pools: GeckoTerminal, all of the token&apos;s
                Solana pools{board.onchainAt ? `, ${dayTime(board.onchainAt)}` : ""}.
                {board.onchainMissing > 0 ? ` A dash: GeckoTerminal has no pool figures (${board.onchainMissing} tokens).` : ""}
              </p>
            </div>
          </details>
        </>
      )}
    </main>
  );
}
