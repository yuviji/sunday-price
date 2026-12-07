"use client";

// No wallet signs on this page. The button asks our Solana Action for Jupiter's real mainnet sale transaction,
// then shows it decoded and labelled Not sent. Nothing on this path may read as a finished sale.
import { useRef, useState } from "react";
import type { ActionPost } from "@/lib/actions.ts";
import { AVERAGE_LINE, buttonLabel } from "@/lib/copy.ts";
import { CREDIT, FRIDAY_LABEL, GT_CREDIT, type Ticker, UNAVAILABLE, USDC_DECIMALS } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { dayTime, ptTime, quotedLine, routeVenues, shortAddress, tokenCount, usd, usdFloor } from "@/lib/format.ts";
import type { Holding } from "@/lib/holdings.ts";
import { holdingsHref, type Source } from "@/lib/source.ts";
import { NOT_FOR_US } from "@/lib/replay.ts";
import type { Described } from "@/lib/tx.ts";
import { Icon } from "../../glyph.tsx";

type Props = { ticker: Ticker; source: Source; signer: string; image: string | null; holding: Holding | null; problem: string | null };

type Build =
  | { state: "idle" }
  | { state: "building" }
  | { state: "built"; post: ActionPost; tx: Described }
  | { state: "error"; message: string };

/** Exact USDC to the base unit, for the decoded panel: "$680.517730". */
const usdcExact = (raw: string) => `$${(Number(raw) / 10 ** USDC_DECIMALS).toLocaleString("en-US", { minimumFractionDigits: 6 })}`;

async function readJson(res: Response): Promise<{ message?: string } & Record<string, unknown>> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

function NotSent({ build, holding, ticker, source }: { build: Extract<Build, { state: "built" }>; holding: Holding; ticker: Ticker; source: Source }) {
  const { post, tx } = build;
  const swap = tx.swap;
  const perRaw = holding.shares / Number(holding.raw);
  const into = swap?.destination;
  const sim = post.details.simulationError;
  return (
    <>
      <p className="ns-word">
        <Icon kind="stop" />
        Not sent
      </p>
      <p className="ns-lead">This is Jupiter&apos;s real mainnet sale transaction. Nothing was signed or sent.</p>
      <p className="ns-who">
        {source.kind === "sample" ? (
          <>
            A sale has to come from a wallet that holds the tokens, so we built it for a public wallet that holds {ticker} (
            <span className="mono">{shortAddress(tx.signer)}</span>). We don&apos;t have its key. Only its owner could sign it.
          </>
        ) : (
          <>Built for the wallet you pasted. Only its owner can sign it, in their own wallet. This page can&apos;t.</>
        )}
      </p>
      <dl className="ns-list">
        {swap ? (
          <>
            <div>
              <dt>Sells</dt>
              <dd>
                {tokenCount(Number(swap.inAmountRaw) * perRaw)} {ticker}
                <small>
                  {BigInt(swap.inAmountRaw).toLocaleString("en-US")} base units
                  {swap.source && (
                    <>
                      {" "}
                      from token account <span className="mono">{shortAddress(swap.source.address)}</span>
                      {swap.source.program === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ? " (Token-2022)" : ""}
                    </>
                  )}
                </small>
              </dd>
            </div>
            <div>
              <dt>For at least</dt>
              <dd>
                {usdcExact(swap.minOutRaw)} in USDC
                <small>
                  Jupiter&apos;s quote of {usdcExact(swap.quotedOutRaw)} less {(swap.slippageBps / 100).toFixed(2)}% slippage. Jupiter&apos;s program
                  stops the swap if less would come out.
                </small>
              </dd>
            </div>
            <div>
              <dt>Into</dt>
              <dd>
                {into?.exists ? (
                  <>
                    USDC account <span className="mono">{shortAddress(into.address)}</span>
                  </>
                ) : (
                  "A USDC account this transaction opens"
                )}
              </dd>
            </div>
          </>
        ) : null}
        <div>
          <dt>Signer</dt>
          <dd>
            <span className="mono wrap">{tx.signer}</span>
            <small>
              {tx.signaturesRequired} signature needed, {tx.unsigned ? "none" : "some"} present
            </small>
          </dd>
        </div>
        <div>
          <dt>Programs</dt>
          <dd>{tx.programs.map((p) => p.name ?? shortAddress(p.id)).join(", ")}</dd>
        </div>
        <div>
          <dt>Jupiter&apos;s check</dt>
          <dd>
            {sim === null ? "Simulated on mainnet with no error" : `Simulated on mainnet: it would fail (${sim})`}
            {post.details.simulationSlot !== null && <small>Slot {post.details.simulationSlot.toLocaleString("en-US")}</small>}
          </dd>
        </div>
        {post.details.lastValidBlockHeight !== null && (
          <div>
            <dt>Expires</dt>
            <dd>
              After block {post.details.lastValidBlockHeight.toLocaleString("en-US")}
              <small>About a minute after it was built. After that nobody can use it.</small>
            </dd>
          </div>
        )}
      </dl>
      {swap && holding.quote.kind === "ok" && holding.quote.minOutUsdcRaw !== null && holding.quote.minOutUsdcRaw !== swap.minOutRaw && (
        <p className="ns-who">
          Jupiter quoted again when it built this, so its least is {usdFloor(Number(swap.minOutRaw) / 10 ** USDC_DECIMALS)}, not the
          button&apos;s {usdFloor(holding.quote.minOutUsdc ?? 0)}.
        </p>
      )}
      {tx.note && <p className="ns-who">{tx.note}</p>}
      <details className="ns-raw">
        <summary>The transaction itself</summary>
        <code>{post.transaction}</code>
      </details>
    </>
  );
}

export function DecideView({ ticker, source, signer, image, holding, problem }: Props) {
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const panel = useRef<HTMLElement>(null);
  const back = holdingsHref(source);

  async function onSell() {
    if (!holding || build.state === "building") return;
    setBuild({ state: "building" });
    try {
      const href = `/api/actions/sell?ticker=${ticker}${source.kind === "sample" ? `&raw=${holding.raw}` : ""}`;
      const res = await fetch(href, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: signer }) });
      const body = await readJson(res);
      if (!res.ok || body.type !== "transaction") {
        setBuild({ state: "error", message: body.message ?? "Our server didn't answer. Try again." });
        return;
      }
      const post = body as unknown as ActionPost;
      const txRes = await fetch("/api/tx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transaction: post.transaction }) });
      const tx = await readJson(txRes);
      if (!txRes.ok) {
        setBuild({ state: "error", message: tx.message ?? "We couldn't read the transaction back. Try again." });
        return;
      }
      setBuild({ state: "built", post, tx: tx as unknown as Described });
      requestAnimationFrame(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch {
      setBuild({ state: "error", message: "We couldn't reach this page's server. Check your connection." });
    }
  }

  const quote = holding?.quote;
  const count = holding ? `${tokenCount(holding.shares)} ${ticker}` : ticker;

  return (
    <main className="page decide">
      <div className="hero">
        <h1 className="top">
          {image ? <img className="coin" src={image} alt="" width={32} height={32} /> : <span className="coin coin-empty" aria-hidden="true" />}
          <span>{count}</span>
        </h1>

        <div className="core">
          {!holding || !quote ? (
            <div className="verdict verdict-error">
              <p className="verdict-word">
                <Icon kind="offline" />
                {problem?.startsWith("This wallet holds no") ? `No ${ticker} here` : "No numbers right now"}
              </p>
              <p className="verdict-reason">{problem}</p>
              <a className="secondary button-link" href={back}>
                Back to holdings
              </a>
            </div>
          ) : (
            <>
              <p className="d-market">{holding.marketUsd === null ? "Market price missing · CoinGecko" : `Market price ${usd(holding.marketUsd)} · CoinGecko`}</p>
              {quote.kind === "ok" ? (
                <>
                  <section className="answer">
                    <p className="now">Sell it now:</p>
                    <div className="figure-box" style={{ "--em": figureEm(usd(quote.outUsdc)) } as React.CSSProperties}>
                      <p className="figure">{usd(quote.outUsdc)}</p>
                    </div>
                  </section>
                  {quote.minOutUsdc !== null && (
                    <button type="button" className="primary sell" onClick={onSell} aria-disabled={build.state === "building" || undefined}>
                      {build.state === "building" ? "Building the transaction…" : buttonLabel(quote.minOutUsdc)}
                    </button>
                  )}
                  <a className="more" href={back}>
                    Keep it
                  </a>
                </>
              ) : quote.kind === "cant_sell" ? (
                <div className="verdict verdict-risk">
                  <p className="verdict-word">
                    <Icon kind="blocked" />
                    Can&apos;t sell
                  </p>
                  <p className="verdict-reason">{quote.reason}</p>
                  <p className="verdict-next">You keep it.</p>
                </div>
              ) : (
                <div className="verdict verdict-error">
                  <p className="verdict-word">
                    <Icon kind="offline" />
                    No quote right now
                  </p>
                  <p className="verdict-reason">We asked Jupiter for a price and it didn&apos;t answer.</p>
                  <a className="secondary button-link" href={holdingsHref(source, ticker)}>
                    Try again
                  </a>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {(build.state === "built" || build.state === "error") && holding && (
        <section ref={panel} className={`not-sent${build.state === "error" ? " ns-error" : ""}`} aria-live="polite">
          {build.state === "built" ? (
            <NotSent build={build} holding={holding} ticker={ticker} source={source} />
          ) : (
            <>
              <p className="ns-word">
                <Icon kind="offline" />
                No transaction
              </p>
              <p className="ns-lead">{build.message} Nothing was signed or sent.</p>
            </>
          )}
        </section>
      )}

      {holding && quote && (
        <section className="fine-print" aria-labelledby="d-fine-title">
          <h2 id="d-fine-title">How this works</h2>
          <div className="fine">
            {holding.friday.ok ? (
              <p>
                {FRIDAY_LABEL}: {usd(holding.friday.usd)}
                <br />
                <a href={`https://www.geckoterminal.com/solana/pools/${holding.friday.poolAddress}`}>Traded {ptTime(holding.friday.candleStartPt)} · GeckoTerminal</a>
              </p>
            ) : (
              <p>{UNAVAILABLE}</p>
            )}
            {(quote.kind === "ok" || quote.kind === "cant_sell") && <p>{quote.kind === "ok" ? `${quotedLine(quote.quotedAt)} · Jupiter` : `Checked ${dayTime(quote.quotedAt)} · Jupiter`}</p>}
          </div>
          <div className="how">
            <p>
              <b>{AVERAGE_LINE}</b>
            </p>
            <p>
              <b>Sell it now</b> is what Jupiter would pay, in USDC (a digital dollar), for {count} in one sale
              {quote.kind === "ok" && routeVenues(quote.route) ? `, through ${routeVenues(quote.route)}` : ""}.
            </p>
            {quote.kind === "ok" && quote.minOutUsdc !== null && (
              <p>
                <b>The button</b> shows the least the sale can pay: {usdFloor(quote.minOutUsdc)}, the quote less 0.50% for the price moving while it
                goes through. If less would come out, the swap stops and you keep your tokens. That is the &ldquo;or not at all&rdquo;.
              </p>
            )}
            <p>
              <b>Keeping is the default.</b> Nothing happens unless you press the button, and on this page pressing it only builds the transaction
              and shows it. Signing needs the wallet that holds the tokens.
            </p>
            {source.kind === "sample" && (
              <p>
                <b>The sample</b> is not anyone&apos;s wallet. To build a real transaction for it we use a public wallet that holds {ticker},{" "}
                <span className="mono wrap">{signer}</span>.
              </p>
            )}
          </div>
        </section>
      )}

      <p className="d-back">
        <a href={back}>{source.kind === "sample" ? "All sample holdings" : "All holdings in this wallet"}</a>
      </p>

      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
