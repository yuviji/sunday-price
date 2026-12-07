// Holdings (scope B flow 2): the sample basket by default, or any wallet pasted as ?wallet=, read-only.
// Every figure is live: CoinGecko's price, Jupiter's quote for the whole balance, and Friday's on-chain price.
import type { Metadata } from "next";
import { CREDIT, FRIDAY_LABEL, GT_CREDIT, TICKERS, UNAVAILABLE } from "@/lib/constants.ts";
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

function Row({ h, source }: { h: Holding; source: Source }) {
  return (
    <li>
      <a className="h-row" href={holdingsHref(source, h.ticker)}>
        <p className="h-name">
          <b>
            {tokenCount(h.shares)} {h.ticker}
          </b>{" "}
          <span>{STOCK_NAMES[h.ticker]}</span>
        </p>
        <div className="h-pair">
          <div>
            <p className="h-label">Market price</p>
            {h.marketUsd === null ? <p className="h-fig h-word h-quiet">Missing</p> : <p className="h-fig">{usd(h.marketUsd)}</p>}
          </div>
          <div>
            <p className="h-label">What selling pays</p>
            <Selling h={h} />
          </div>
        </div>
        <p className="h-friday">
          {h.friday.ok ? (
            <>
              {FRIDAY_LABEL}: <span className="nowrap">{usd(h.friday.usd)}</span>
            </>
          ) : (
            UNAVAILABLE
          )}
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
        <h1 className="h-title">{wallet ? `Wallet ${shortAddress(source.address)}` : "Sample holdings"}</h1>
        <p className="h-sub">
          {wallet ? "Read from Solana just now. Read-only: nothing to sign." : "A sample basket, not anyone's wallet. Priced live."}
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
        <p className="h-empty">This wallet holds none of the six stock tokens we cover: {TICKERS.join(", ")}.</p>
      ) : (
        <ul className="h-list">
          {result.holdings.map((h) => (
            <Row key={h.ticker} h={h} source={source} />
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
          <button type="submit" className="primary">Read wallet</button>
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
            <a href="/holdings">Back to the sample</a>
          </p>
        )}
      </form>

      <section className="fine-print" aria-labelledby="h-fine-title">
        <h2 id="h-fine-title">Where these numbers come from</h2>
        <div className="how">
          <p>
            <b>Market price</b> is your tokens at CoinGecko&apos;s current price for each stock token. {AVERAGE_LINE}
          </p>
          <p>
            <b>What selling pays</b> is Jupiter&apos;s live quote, in USDC (a digital dollar), for the whole balance at once. Jupiter looks across
            Solana&apos;s exchanges for the best price. It&apos;s only a quote: nothing is bought or sold here.
          </p>
          <p>
            <b>{FRIDAY_LABEL}</b> is the same tokens at the last trade on Solana before 1:00 PM PT Friday, from GeckoTerminal&apos;s one-minute data.{" "}
            {UNAVAILABLE} means no trade in that window, so we show no number.
          </p>
          <p>
            <b>Token counts</b> are what a wallet shows: xStocks scale each token by a share multiplier, which we read from Solana.
          </p>
        </div>
      </section>

      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
