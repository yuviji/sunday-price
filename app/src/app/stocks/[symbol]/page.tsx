// One xStock: what a sale pays at five sizes (live Jupiter quotes), and the Solana pools behind its price (GeckoTerminal).
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isTicker } from "@/lib/constants.ts";
import { dayTime, shortAddress, usd, usdAmount, usdCompact } from "@/lib/format.ts";
import { signedPct } from "@/lib/record.ts";
import { cachedDepth, cachedPools, dexName, findXStock, plainName, type Depth, type Pools, type SaleStep, type XToken } from "@/lib/xstocks.ts";
import { Icon } from "../../glyph.tsx";
import { Credit } from "../../credit.tsx";
import { Flip } from "../../flip.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ symbol: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = findXStock(decodeURIComponent((await params).symbol));
  return t ? { title: `${t.symbol}: what a sale pays`, description: `What selling ${t.symbol} pays, from $100 to $100,000.` } : {};
}

/** The size the ticket shows: the one asked for, else $1,000, else the biggest Jupiter could quote. */
function lead(steps: SaleStep[], size: number): SaleStep | null {
  const ok = (s: SaleStep) => s.quote.kind === "ok";
  return steps.find((s) => s.size === size && ok(s)) ?? steps.find((s) => s.size === 1_000 && ok(s)) ?? [...steps].reverse().find(ok) ?? null;
}

function Curve({ t, depth, size }: { t: XToken; depth: Depth; size: number }) {
  if (!depth.ok) {
    if ("thin" in depth && depth.thin) {
      return (
        <div className="verdict verdict-risk">
          <p className="verdict-word">
            <Icon kind="blocked" />
            No real market
          </p>
          <p className="verdict-reason">
            Jupiter prices {t.symbol} at {usd(depth.priceUsd)}. Selling $100 of it pays {usd(depth.paysFor100)}. <span className="nowrap">Quoted {dayTime(depth.quotedAt)}.</span>
          </p>
        </div>
      );
    }
    return (
      <div className="verdict verdict-error">
        <p className="verdict-word">
          <Icon kind={"cantSell" in depth && depth.cantSell ? "blocked" : "offline"} />
          {"cantSell" in depth && depth.cantSell ? "Can't sell" : "No quote right now"}
        </p>
        <p className="verdict-reason">{"detail" in depth ? depth.detail : ""}</p>
        <a className="secondary button-link" href={`/stocks/${encodeURIComponent(t.symbol)}`}>
          Try again
        </a>
      </div>
    );
  }
  const top = lead(depth.steps, size);
  if (!top || top.quote.kind !== "ok") return null;
  const href = (n: number) => `/stocks/${encodeURIComponent(t.symbol)}${n === 1_000 ? "" : `?size=${n}`}`;
  return (
    <>
      <Flip
        className="s-flip is-natural"
        faceClassName="ticket s-ticket"
        frontLabel="Flip for how this was quoted"
        backLabel="Flip back to the figure"
        front={
          <div className="s-lead">
            <p className="t-small">Sell {usdAmount(top.size)} of {t.symbol}, get</p>
            <p className="s-lead-fig t-fig">{usd(top.quote.outUsdc)}</p>
          </div>
        }
        back={
          <div className="t-slip s-back">
            <p className="row"><span>Sell</span><span>{usdAmount(top.size)} of {t.symbol}</span></p>
            <p className="row"><span>Jupiter pays</span><span>{usd(top.quote.outUsdc)}</span></p>
            {top.size !== 100 && top.vsSmallPct !== null && <p className="row"><span>Per token vs $100</span><span>{signedPct(top.vsSmallPct)}</span></p>}
            <p className="row"><span>Quoted</span><span>{dayTime(depth.quotedAt)}</span></p>
            <p className="s-note">Each size sells the tokens its dollars buy at the $100 rate, so a drop is your sale moving the price.</p>
          </div>
        }
      />
      <nav className="s-sizes" aria-label="Sale size">
        {depth.steps.map((s) => (
          <a key={s.size} className={`s-size${s.size === top.size ? " is-on" : ""}`} href={href(s.size)} aria-current={s.size === top.size ? "page" : undefined}>
            {usdAmount(s.size)}
          </a>
        ))}
      </nav>
    </>
  );
}

function PoolList({ pools }: { pools: Pools }) {
  if (!pools.ok) return <p className="s-note">GeckoTerminal didn&apos;t answer.</p>;
  if (!pools.pools.length) return <p className="s-note">GeckoTerminal lists no Solana pools for this token.</p>;
  const shown = pools.pools.slice(0, 6);
  return (
    <>
      <div className="b-scroll">
        <table className="b-table s-pools">
          <thead>
            <tr>
              <th scope="col">Pool</th>
              <th scope="col">Exchange</th>
              <th scope="col">In the pool</th>
              <th scope="col">Traded 24h</th>
              <th scope="col">Sells, buys 24h</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.address}>
                <th scope="row">
                  <a href={`https://www.geckoterminal.com/solana/pools/${p.address}`} rel="noopener">
                    {p.name} <span className="mono">{shortAddress(p.address)}</span>
                  </a>
                </th>
                <td>{dexName(p.dex)}</td>
                <td>{p.reserveUsd === null ? "–" : usdCompact(p.reserveUsd)}</td>
                <td>{p.volume24hUsd === null ? "–" : usdCompact(p.volume24hUsd)}</td>
                <td>{p.sells24h === null ? "–" : `${p.sells24h.toLocaleString("en-US")}, ${(p.buys24h ?? 0).toLocaleString("en-US")}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="s-note">
        {pools.pools.length > shown.length ? `${shown.length} biggest of ${pools.pools.length} pools. ` : ""}GeckoTerminal, {dayTime(pools.at)}.
      </p>
    </>
  );
}

export default async function StockPage({ params, searchParams }: Props) {
  const asked = Number((await searchParams).size);
  const size = Number.isFinite(asked) && asked > 0 ? asked : 1_000;
  const raw = decodeURIComponent((await params).symbol);
  const t = findXStock(raw);
  if (!t) notFound();
  if (t.symbol !== raw) redirect(`/stocks/${encodeURIComponent(t.symbol)}${size === 1_000 ? "" : `?size=${size}`}`);
  const [depth, pools] = await Promise.all([cachedDepth(t), cachedPools(t.mint)]);
  const covered = isTicker(t.symbol);
  return (
    <main className="page stock-page">
      <header className="h-head">
        <h1 className="t-head">{plainName(t.name)}</h1>
      </header>
      <section className="s-sec" aria-labelledby="sizes">
        <h2 id="sizes" className="sr-only">What a sale pays</h2>
        <Curve t={t} depth={depth} size={size} />
      </section>
      <details className="fine-print s-sec">
        <summary>
          <h2 className="s-h">Where it trades</h2>
        </summary>
        <PoolList pools={pools} />
      </details>
      {covered && (
        <p className="s-more">
          <a className="link" href={`/replay?t=${t.symbol}`}>Replay its weekends</a>
        </p>
      )}
      <Credit also={["GeckoTerminal", "Jupiter"]} />
    </main>
  );
}
