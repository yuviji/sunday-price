// One xStock: what a sale pays at five sizes (live Jupiter quotes), and the Solana pools behind its price (GeckoTerminal).
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CREDIT, GT_CREDIT, JUPITER_CREDIT, NOT_FOR_US, isTicker } from "@/lib/constants.ts";
import { dayTime, shortAddress, usd, usdAmount, usdCompact } from "@/lib/format.ts";
import { signedPct } from "@/lib/record.ts";
import { cachedDepth, cachedPools, dexName, findXStock, plainName, type Depth, type Pools, type SaleStep, type XToken } from "@/lib/xstocks.ts";
import { Icon } from "../../glyph.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ symbol: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = findXStock(decodeURIComponent((await params).symbol));
  return t ? { title: `${t.symbol}: what a sale pays`, description: `What selling ${t.symbol} pays at $100 to $100,000, and the Solana pools behind its price.` } : {};
}

/** The biggest size Jupiter could quote: the page's one number. */
function lead(steps: SaleStep[]): SaleStep | null {
  return [...steps].reverse().find((s) => s.quote.kind === "ok" && s.vsSmallPct !== null) ?? null;
}

function Curve({ t, depth }: { t: XToken; depth: Depth }) {
  if (!depth.ok) {
    if ("thin" in depth && depth.thin) {
      return (
        <div className="verdict verdict-risk">
          <p className="verdict-word">
            <Icon kind="blocked" />
            No real market
          </p>
          <p className="verdict-reason">
            Jupiter prices {t.symbol} at {usd(depth.priceUsd)}, but selling $100 of it at that price would pay {usd(depth.paysFor100)}. Quoted {dayTime(depth.quotedAt)}.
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
  const top = lead(depth.steps);
  const worst = Math.max(1, ...depth.steps.map((s) => Math.abs(Math.min(0, s.vsSmallPct ?? 0))));
  return (
    <>
      {top && top.size > 100 && top.quote.kind === "ok" && (
        <div className="s-lead">
          <p className="s-lead-label">Sell {usdAmount(top.size)} of it, get</p>
          <p className="s-lead-fig">{usd(top.quote.outUsdc)}</p>
          <p className="s-lead-note">
            {Math.abs(top.vsSmallPct as number) < 0.05 ? "The same per token as a $100 sale." : `${signedPct(top.vsSmallPct as number).replace("+", "")} per token against a $100 sale.`}
          </p>
        </div>
      )}
      <table className="s-curve">
        <caption className="sr-only">What each sale size pays</caption>
        <thead>
          <tr>
            <th scope="col">Sell</th>
            <th scope="col">Jupiter pays</th>
            <th scope="col">Per token vs $100</th>
          </tr>
        </thead>
        <tbody>
          {depth.steps.map((s) => (
            <tr key={s.size}>
              <th scope="row">{usdAmount(s.size)}</th>
              <td>{s.quote.kind === "ok" ? usd(s.quote.outUsdc) : s.quote.kind === "cant_sell" ? "Can't sell" : "No quote"}</td>
              <td className="s-pct">
                {s.vsSmallPct === null ? (
                  "–"
                ) : (
                  <>
                    <span className="s-bar" style={{ "--w": `${(Math.abs(Math.min(0, s.vsSmallPct)) / worst) * 100}%` } as React.CSSProperties} aria-hidden="true" />
                    {s.size === 100 ? "–" : signedPct(s.vsSmallPct)}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="s-note">
        Each row sells as many tokens as the dollar amount buys at the $100 sale&apos;s rate, so the drop down the column is the sale moving the price as it
        fills. Live Jupiter quotes, USDC out, 0.5% slippage, {dayTime(depth.quotedAt)}. A quote, not a sale.
      </p>
    </>
  );
}

function PoolList({ pools }: { pools: Pools }) {
  if (!pools.ok) return <p className="s-note">GeckoTerminal did not answer, so no pools are listed.</p>;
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
              <th scope="col">Sells · buys 24h</th>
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
                <td>{p.sells24h === null ? "–" : `${p.sells24h.toLocaleString("en-US")} · ${(p.buys24h ?? 0).toLocaleString("en-US")}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="s-note">
        {pools.pools.length > shown.length ? `The ${shown.length} biggest of ${pools.pools.length} pools. ` : ""}GeckoTerminal, {dayTime(pools.at)}.
      </p>
    </>
  );
}

export default async function StockPage({ params }: Props) {
  const raw = decodeURIComponent((await params).symbol);
  const t = findXStock(raw);
  if (!t) notFound();
  if (t.symbol !== raw) redirect(`/stocks/${encodeURIComponent(t.symbol)}`);
  const [depth, pools] = await Promise.all([cachedDepth(t), cachedPools(t.mint)]);
  const covered = isTicker(t.symbol);
  return (
    <main className="page stock-page">
      <header className="h-head">
        <p className="s-back">
          <a href="/stocks">All stock tokens</a>
        </p>
        <h1 className="h-title">
          {plainName(t.name)} <span className="s-sym">{t.symbol}</span>
        </h1>
      </header>
      <section className="s-sec" aria-labelledby="sizes">
        <h2 id="sizes" className="s-h">What a sale pays</h2>
        <Curve t={t} depth={depth} />
      </section>
      <section className="s-sec" aria-labelledby="pools">
        <h2 id="pools" className="s-h">Where it trades</h2>
        <PoolList pools={pools} />
      </section>
      {covered && (
        <p className="s-more">
          <a href={`/${t.symbol}`}>Friday&apos;s amount, sold now</a>
          <a href="/record">Every weekend since June</a>
        </p>
      )}
      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{JUPITER_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
