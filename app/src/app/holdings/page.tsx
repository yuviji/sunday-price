// Holdings (scope B flow 2): the sample basket by default, or any wallet pasted as ?wallet=, read-only.
// Every figure is live: CoinGecko's price, Jupiter's quote for the whole balance, and Friday's on-chain price.
import type { Metadata } from "next";
import { CREDIT, FRIDAY_LABEL, GT_CREDIT, JUPITER_CREDIT, TICKERS, UNAVAILABLE } from "@/lib/constants.ts";
import { shortAddress, tokenCount, usd } from "@/lib/format.ts";
import { type Holding, getHoldings } from "@/lib/holdings.ts";
import { holdingsHref, parseSource, type Source } from "@/lib/source.ts";
import { NOT_FOR_US, STOCK_NAMES } from "@/lib/replay.ts";
import { AVERAGE_LINE } from "@/lib/copy.ts";
import { Icon } from "../glyph.tsx";

export const metadata: Metadata = { title: "Holdings" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function Selling({ h }: { h: Holding }) {
  const q = h.quote;
  if (q.kind === "ok") return <p className="h-fig">{usd(q.outUsdc)}</p>;
  if (q.kind === "cant_sell") {
    return (
      <p className="h-fig h-word verdict-risk">
        <Icon kind="blocked" />
        Can&apos;t sell
      </p>
    );
  }
  return <p className="h-fig h-word h-quiet">No quote right now</p>;
}

/** One figure per row: what selling pays. Market price and Friday sit under it, small, never beside it. The first row is the page's hero. */
/** One figure per row: what selling pays. Market price and Friday share one small line under it, never beside it. The first row is the page's hero. */
function Row({ h, source, first }: { h: Holding; source: Source; first: boolean }) {
  const market = h.marketUsd === null ? "Market price missing" : `Market ${usd(h.marketUsd)}`;
  const friday = h.friday.ok ? `Friday ${usd(h.friday.usd)}` : UNAVAILABLE;
  return (
    <li className={first ? "h-first" : undefined}>
      <a className="h-row" href={holdingsHref(source, h.ticker)}>
        <p className="h-name">
          {h.image ? <img className="h-coin" src={h.image} alt="" width={22} height={22} /> : <span className="h-coin coin-empty" aria-hidden="true" />}
          <b>
            {tokenCount(h.shares)} {h.ticker}
          </b>{" "}
          <span>{STOCK_NAMES[h.ticker]}</span>
        </p>
        {first && <p className="h-label">What selling pays</p>}
        <Selling h={h} />
        <p className="h-small">
          {market} · <span className="nowrap">{friday}</span>
        </p>
        <p className="h-go">
          Sell or keep <span aria-hidden="true">→</span>
        </p>
      </a>
    </li>
  );
}

export default async function HoldingsPage({ searchParams }: Props) {
  const q = await searchParams;
  const parsed = parseSource(one(q.wallet));
  const source: Source = parsed.ok ? parsed.source : { kind: "sample" };
  const result = await getHoldings(source);
  const wallet = source.kind === "wallet";

  return (
    <main className="page holdings">
      <header className="h-head">
        <h1 className="h-title">{wallet ? `Wallet ${shortAddress(source.address)}` : "Holdings"}</h1>
        <p className="h-sub">
          {wallet ? "Read from Solana just now. What selling pays, next to Friday." : "What selling pays now, next to Friday."}
        </p>
        <p className="h-key">
          Market = CoinGecko&apos;s price
          <br />
          Friday = {FRIDAY_LABEL}
        </p>
      </header>

      {!result.ok ? (
        <div className="verdict verdict-error">
          <p className="verdict-word">
            <Icon kind="offline" />
            No numbers right now
          </p>
          <p className="verdict-reason">{result.reason}</p>
          <a className="secondary button-link" href={holdingsHref(source)}>
            Try again
          </a>
        </div>
      ) : result.holdings.length === 0 ? (
        <div className="h-empty-wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
<img className="state-art" src="/art/empty-holdings.webp" width={512} height={512} alt="" aria-hidden="true" />
        <p className="h-empty">This wallet holds none of the six stock tokens we cover: {TICKERS.join(", ")}.</p>
        </div>
      ) : (
        <ul className="h-list">
          {result.holdings.map((h, i) => (
            <Row key={h.ticker} h={h} source={source} first={i === 0} />
          ))}
        </ul>
      )}
      {result.ok && result.coinMissing && <p className="h-note">{result.coinMissing}</p>}

      <form className="h-wallet" action="/holdings" method="get">
        <label htmlFor="wallet">{wallet ? "Read another wallet" : "Or read your own wallet"}</label>
        <div className="ask-row">
          <div className={`field${parsed.ok ? "" : " field-error"}`}>
            <input
              id="wallet"
              name="wallet"
              placeholder="Paste a Solana address"
              defaultValue={parsed.ok ? (wallet ? source.address : "") : parsed.typed}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={parsed.ok ? undefined : true}
              aria-describedby={parsed.ok ? "wallet-help" : "wallet-error"}
            />
          </div>
          <button type="submit" className="outline">Read wallet</button>
        </div>
        {parsed.ok ? (
          <p id="wallet-help" className="h-help">
            We only read balances from Solana. No connecting, no signing.
          </p>
        ) : (
          <p id="wallet-error" className="ask-error" role="alert">
            {parsed.message}
          </p>
        )}
        {wallet && (
          <p className="h-help">
            <a href="/holdings">Clear wallet</a>
          </p>
        )}
      </form>

      <details className="fine-print">
        <summary><h2 id="h-fine-title">Where these numbers come from</h2></summary>
        <div className="how">
          <p>
            <b>Market price</b> is your tokens at CoinGecko&apos;s current price for each stock token. {AVERAGE_LINE}
          </p>
          <p>
            <b>What selling pays</b> is Jupiter&apos;s live quote, in USDC (a digital dollar), for the whole balance at once. Jupiter looks across
            Solana&apos;s exchanges for the best price. It&apos;s only a quote: nothing is bought or sold here.
          </p>
          <p>
            <b>On Friday</b> is the same tokens at the last trade on Solana before 1:00 PM PT Friday, from GeckoTerminal&apos;s one-minute data, labelled {FRIDAY_LABEL}.{" "}
            {UNAVAILABLE} means no trade in that window, so we show no number.
          </p>
          <p>
            <b>Token counts</b> are what a wallet shows: xStocks scale each token by a share multiplier, which we read from Solana.
          </p>
        </div>
      </details>

      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{JUPITER_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
