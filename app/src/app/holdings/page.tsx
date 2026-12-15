// Holdings (scope B flow 2): any wallet pasted as ?wallet=, read-only. No address yet: one field to paste one.
// Every figure is live: CoinGecko's price and Jupiter's quote for the whole balance; the Dec 4 on-chain price is committed.
import type { Metadata } from "next";
import { UNAVAILABLE } from "@/lib/constants.ts";
import { shortAddress } from "@/lib/format.ts";
import { money } from "../../ui/fmt.ts";
import { Button, ButtonLink } from "../../ui/Button.tsx";
import { type Holding, getHoldings } from "@/lib/holdings.ts";
import { holdingsHref, parseSource, type Source } from "@/lib/source.ts";
import { STOCK_NAMES } from "@/lib/replay.ts";
import { AVERAGE_LINE } from "@/lib/copy.ts";
import { fridayDateLabel } from "@/lib/friday.ts";

const TITLE = "What's in your wallet";
const DESCRIPTION = "Paste a Solana address to see what each tokenized stock in it sells for right now.";
export const metadata: Metadata = { title: TITLE, description: DESCRIPTION, openGraph: { title: TITLE, description: DESCRIPTION }, twitter: { title: TITLE, description: DESCRIPTION } };

/** The committed reference is one dated Friday, so the fold names its date. */
const REF_DAY = fridayDateLabel() ?? "Dec 4";

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six"];
const countWord = (n: number) => WORDS[n] ?? String(n);
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function Selling({ h }: { h: Holding }) {
  const q = h.quote;
  if (q.kind === "ok") return <p className="t-mid">{money(q.outUsdc)}</p>;
  if (q.kind === "cant_sell") return <p className="t-stub risk">No buyer right now.</p>;
  return <p className="t-stub">The wire&rsquo;s down.</p>;
}

/** One certificate per stock: the ticker, "sells for", the figure. The whole card opens sell or keep. */
function Row({ h, source }: { h: Holding; source: Source }) {
  return (
    <a className="ticket cert" href={holdingsHref(source, h.ticker)} aria-label={`${h.ticker} (${STOCK_NAMES[h.ticker]}): sell or keep`}>
      <span className="chip-pick">{h.ticker}</span>
      <p className="t-small">sells for</p>
      <Selling h={h} />
    </a>
  );
}

/** One certificate out of the envelope at a time; the next is one tap away (?i=). */
function OneCert({ holdings, source, at }: { holdings: Holding[]; source: Source; at: string | undefined }) {
  const n = holdings.length;
  const i = Math.min(n - 1, Math.max(0, Number.parseInt(at ?? "0", 10) || 0));
  const next = holdings[(i + 1) % n];
  const base = holdingsHref(source);
  const href = `${base}${base.includes("?") ? "&" : "?"}i=${(i + 1) % n}`;
  return (
    <div className="certs">
      <Row h={holdings[i]} source={source} />
      {n > 1 && (
        <p className="next-links">
          <ButtonLink href={href}>
            Next: {next.ticker}
          </ButtonLink>
        </p>
      )}
    </div>
  );
}

export default async function HoldingsPage({ searchParams }: Props) {
  const q = await searchParams;
  const parsed = parseSource(one(q.wallet));
  const source: Source | null = parsed.ok ? parsed.source : null;
  const result = source ? await getHoldings(source) : null;
  // Open pressed with nothing pasted: say so instead of doing nothing.
  const emptySubmit = parsed.ok && !source && q.wallet !== undefined;

  return (
    <main className="page holdings">
      <h1 className="t-head head">
        {result?.ok && result.holdings.length > 0 ? `${countWord(result.holdings.length)} ${result.holdings.length === 1 ? "stock" : "stocks"} inside.` : "What\u2019s in your wallet?"}
      </h1>
      {source ? (
        <p className="h-to t-slip">Wallet {shortAddress(source.address)}</p>
      ) : (
        <p className="h-to t-slip">Paste a Solana address to see what each stock token in it sells for.</p>
      )}

      {!source || !result ? null : !result.ok ? (
        <div className="state-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="print state-art" src="/art/error-inkwell@2x.webp" width={140} height={140} alt="" aria-hidden="true" />
          <p className="t-stub">The wire&rsquo;s down.</p>
          <ButtonLink href={holdingsHref(source)}>
            Try again
          </ButtonLink>
        </div>
      ) : result.holdings.length === 0 ? (
        <div className="state-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="print state-art h-empty-art" src="/art/empty-holdings-ink@2x.webp" width={200} height={200} alt="" aria-hidden="true" />
          <p className="t-stub">No stocks in this wallet.</p>
        </div>
      ) : (
        <OneCert holdings={result.holdings} source={source} at={one(q.i)} />
      )}
      {result?.ok && result.coinMissing && <p className="t-small">{result.coinMissing}</p>}

      <form className="h-label-slip" action="/holdings" method="get">
        <div className={`h-field${parsed.ok && !emptySubmit ? "" : " field-error"}`}>
          <input
            id="wallet"
            name="wallet"
            className="t-slip"
            aria-label="Solana address"
            placeholder="Paste a Solana address"
            defaultValue={parsed.ok ? (source?.address ?? "") : parsed.typed}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-invalid={parsed.ok && !emptySubmit ? undefined : true}
            aria-describedby={parsed.ok && !emptySubmit ? undefined : "wallet-error"}
          />
          <Button type="submit" variant="secondary">Open</Button>
        </div>
        {(!parsed.ok || emptySubmit) && (
          <p id="wallet-error" className="slip t-slip h-bad" role="alert">
            {parsed.ok ? "Paste an address first." : parsed.message}
          </p>
        )}
      </form>

      <details className="fine-print t-slip">
        <summary><h2 id="h-fine-title">Where these numbers come from</h2></summary>
        <div className="how">
          <p>
            <b>Market price</b> is your tokens at CoinGecko&apos;s current price for each stock token. {AVERAGE_LINE}
          </p>
          <p>
            <b>What selling pays</b> is Jupiter&apos;s live quote, in USDC (a digital dollar), for the whole balance at once. Jupiter looks across
            Solana&apos;s exchanges for the best price. Nothing is bought or sold.
          </p>
          <p>
            <b>At the {REF_DAY} price</b> is the same tokens at the last trade on Solana before 1:00 PM PT on Friday, {REF_DAY}, from
            GeckoTerminal&apos;s one-minute data.{" "}
            {UNAVAILABLE} means no trade in that window, so we show no number.
          </p>
          <p>
            <b>Token counts</b> are what a wallet shows: xStocks scale each token by a share multiplier, which we read from Solana.
          </p>
        </div>
      </details>
    </main>
  );
}
