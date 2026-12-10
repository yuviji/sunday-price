"use client";

// No wallet signs on this page. The button asks our Solana Action for Jupiter's real mainnet sale transaction,
// then shows it decoded and labelled Not sent. Nothing on this path may read as a finished sale.
import { useEffect, useRef, useState } from "react";
import type { ActionPost, Moved } from "@/lib/actions.ts";
import { AVERAGE_LINE, buttonLabel } from "@/lib/copy.ts";
import { CREDIT, FRIDAY_LABEL, GT_CREDIT, JUPITER_CREDIT, type Ticker, UNAVAILABLE, USDC_DECIMALS } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { dayTime, ptTime, quotedLine, routeVenues, shortAddress, tokenCount, usd, usdFloor } from "@/lib/format.ts";
import type { Holding } from "@/lib/holdings.ts";
import { noTransactionPanel, notSentPanel, type Panel } from "@/lib/not-sent.ts";
import { NOT_FOR_US } from "@/lib/replay.ts";
import { holdingsHref, type Source } from "@/lib/source.ts";
import { isStale } from "@/lib/stale.ts";
import type { Described } from "@/lib/tx.ts";
import { shareAmount } from "@/lib/share.ts";
import { Icon } from "../../glyph.tsx";
import { ShareLink } from "../../share-link.tsx";
import { Rise } from "../../rise.tsx";

type Problem = { kind: "none" | "error"; text: string };
type Props = { site: string; fridayDate: string | null; ticker: Ticker; source: Source; signer: string; image: string | null; holding: Holding | null; tickets: { keep: string; notSent: string } | null; problem: Problem | null };

/** What the hero shows and the button promises. A 409 from the Action replaces it with the fresh quote. */
type Live = { outUsdc: number; minRaw: string; quotedAt: string; moved: boolean };

type Build = { state: "idle" } | { state: "building" } | { state: "shown"; panel: Panel; error: boolean };

const dollars = (raw: string) => Number(raw) / 10 ** USDC_DECIMALS;

async function readJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

function PanelView({ panel }: { panel: Panel }) {
  return (
    <>
      {panel.transaction && (
        <p className="rc-stamp ns-stamp" aria-hidden="true">
          <span className="rc-stamp-fig">Not sent</span>
        </p>
      )}
      <p className="ns-word">
        <Icon kind={panel.transaction ? "stop" : "offline"} />
        {panel.word}
      </p>
      <p className="ns-lead">{panel.lead}</p>
      {panel.who && <p className="ns-who">{panel.who}</p>}
      {panel.rows.length > 0 && (
        <dl className="ns-list">
          {panel.rows.map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>
                <span className={r.mono ? "mono" : undefined}>{r.value}</span>
                {r.note && <small>{r.note}</small>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {panel.notes.map((n) => (
        <p key={n} className="ns-who">
          {n}
        </p>
      ))}
      {panel.transaction && (
        <details className="ns-raw">
          <summary>The transaction itself</summary>
          <code>{panel.transaction}</code>
        </details>
      )}
    </>
  );
}

export function DecideView({ site, fridayDate, ticker, source, signer, image, holding, tickets, problem }: Props) {
  const quote = holding?.quote;
  const [live, setLive] = useState<Live | null>(
    quote?.kind === "ok" && quote.minOutUsdcRaw ? { outUsdc: quote.outUsdc, minRaw: quote.minOutUsdcRaw, quotedAt: quote.quotedAt, moved: false } : null,
  );
  const [build, setBuild] = useState<Build>({ state: "idle" });
  const [now, setNow] = useState<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const back = holdingsHref(source);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  function show(panel: Panel, error: boolean) {
    setBuild({ state: "shown", panel, error });
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }));
  }

  async function onSell() {
    if (!holding || !live || build.state === "building") return;
    setBuild({ state: "building" });
    try {
      const raw = source.kind === "sample" ? `&raw=${holding.raw}` : "";
      const res = await fetch(`/api/actions/sell?ticker=${ticker}${raw}&min=${live.minRaw}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: signer }),
      });
      const body = await readJson(res);
      if (res.status === 409) {
        // The price moved below what the button promised: nothing was built. Show the new minimum; a second press builds.
        const moved = body as unknown as Moved;
        setLive({ outUsdc: dollars(moved.outUsdcRaw), minRaw: moved.minOutUsdcRaw, quotedAt: moved.quotedAt, moved: true });
        setBuild({ state: "idle" });
        return;
      }
      if (!res.ok || body.type !== "transaction") {
        show(noTransactionPanel(typeof body.message === "string" ? body.message : "Our server didn't answer. Try again."), true);
        return;
      }
      const post = body as unknown as ActionPost;
      const txRes = await fetch("/api/tx", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transaction: post.transaction }) });
      const tx = await readJson(txRes);
      if (!txRes.ok) {
        show(noTransactionPanel(typeof tx.message === "string" ? tx.message : "We couldn't read the transaction back. Try again."), true);
        return;
      }
      setLive((l) => (l ? { ...l, moved: false } : l));
      show(notSentPanel(post, tx as unknown as Described, ticker, holding.shares / Number(holding.raw), source.kind, live.minRaw), false);
    } catch {
      show(noTransactionPanel("We couldn't reach this page's server. Check your connection."), true);
    }
  }

  const count = holding ? `${tokenCount(holding.shares)} ${ticker}` : ticker;
  const friday = holding ? (holding.friday.ok ? `Friday: ${usd(holding.friday.usd)}` : UNAVAILABLE) : null;
  const stale = live !== null && now !== null && isStale(live.quotedAt, now);
  // The tickets carry the quote this page loaded with: once the button has moved to a newer figure they no longer match it.
  const ticketsFit = tickets !== null && live !== null && quote?.kind === "ok" && live.quotedAt === quote.quotedAt;

  return (
    <main className="page decide">
      <div className="hero">
        <div className="core">
          <h1 className="top">
            {image ? <img className="coin" src={image} alt="" width={32} height={32} /> : <span className="coin coin-empty" aria-hidden="true" />}
            <span>{count}</span>
            {friday && (
              <>
                <span className="top-sep" aria-hidden="true">
                  ·
                </span>
                <span className="top-friday">{friday}</span>
              </>
            )}
          </h1>
          {!holding || !quote ? (
            <div className={`verdict${problem?.kind === "none" ? " verdict-none" : " verdict-error"}`}>
              <p className="verdict-word">
                {problem?.kind !== "none" && <Icon kind="offline" />}
                {problem?.kind === "none" ? `No ${ticker} here` : "No numbers right now"}
              </p>
              <p className="verdict-reason">{problem?.text}</p>
              <a className="secondary button-link" href={back}>
                Back to holdings
              </a>
            </div>
          ) : (
            <>
              <p className="d-market">{holding.marketUsd === null ? "Market price missing · CoinGecko" : `Market price ${usd(holding.marketUsd)} · CoinGecko`}</p>
              {quote.kind === "ok" && live ? (
                <>
                  <section className="answer" aria-live="polite">
                    <p className="now">Sell it now:</p>
                    <div className="figure-box" style={{ "--em": figureEm(usd(live.outUsdc)) } as React.CSSProperties}>
                      <p className="figure" key={usd(live.outUsdc)}>
                        <Rise text={usd(live.outUsdc)} />
                      </p>
                    </div>
                  </section>
                  {stale && (
                    <div className="stale" role="status">
                      <Icon kind="clock" />
                      <span>
                        <span className="nowrap">{dayTime(live.quotedAt)}</span>. <span className="nowrap">Over 2 minutes old.</span>
                      </span>
                      <button type="button" onClick={() => window.location.reload()}>
                        Refresh
                      </button>
                    </div>
                  )}
                  {live.moved && (
                    <p className="d-moved" role="status">
                      The price moved.
                    </p>
                  )}
                  <button
                    type="button"
                    className="primary sell"
                    onClick={onSell}
                    aria-disabled={build.state === "building" || undefined}
                    aria-label={build.state === "building" ? undefined : buttonLabel(dollars(live.minRaw))}
                  >
                    {build.state === "building" ? (
                      "Building the transaction…"
                    ) : (
                      <>
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
                          <path d="M9 12h11" />
                          <path d="M16 8l4 4-4 4" />
                        </svg>
                        <span>Sell</span>
                        <span className="floor-chip">floor {usdFloor(dollars(live.minRaw))}</span>
                      </>
                    )}
                  </button>
                  <div className="links">
                    <a className="more" href={ticketsFit && tickets ? tickets.keep : back}>
                      Keep it
                    </a>
                    {!stale && holding.friday.ok && shareAmount(holding.friday.usd) !== null && (
                      <ShareLink site={site} ticker={ticker} amount={shareAmount(holding.friday.usd) as number} quotedAt={live.quotedAt} fridayDate={fridayDate} />
                    )}
                  </div>
                </>
              ) : quote.kind === "cant_sell" ? (
                <div className="verdict verdict-risk">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
<img className="state-art" src="/art/cant-sell.webp" width={512} height={512} alt="" aria-hidden="true" />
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

      {build.state === "shown" && (
        <section ref={panelRef} className={`not-sent${build.error ? " ns-error" : ""}`} aria-live="polite">
          <PanelView panel={build.panel} />
          {!build.error && build.panel.transaction && ticketsFit && tickets && (
            <p className="ns-who">
              <a href={tickets.notSent}>Get Monday&apos;s receipt for this</a>
            </p>
          )}
        </section>
      )}

      {holding && quote && (
        <details className="fine-print">
          <summary><h2 id="d-fine-title">How this works</h2></summary>
          <div className="fine">
            {holding.friday.ok ? (
              <p>
                {count} on Friday: {usd(holding.friday.usd)}
                <br />
                {FRIDAY_LABEL}
                <br />
                <a href={`https://www.geckoterminal.com/solana/pools/${holding.friday.poolAddress}`}>Traded {ptTime(holding.friday.candleStartPt)} · GeckoTerminal</a>
              </p>
            ) : (
              <p>{UNAVAILABLE}</p>
            )}
            {quote.kind === "ok" && live && <p>{quotedLine(live.quotedAt)} · Jupiter</p>}
            {quote.kind === "cant_sell" && <p>Checked {dayTime(quote.quotedAt)} · Jupiter</p>}
          </div>
          <div className="how">
            <p>
              <b>{AVERAGE_LINE}</b>
            </p>
            <p>
              <b>Sell it now</b> is what Jupiter would pay, in USDC (a digital dollar), for {count} in one sale
              {quote.kind === "ok" && routeVenues(quote.route) ? `, through ${routeVenues(quote.route)}` : ""}.
            </p>
            {live && (
              <p>
                <b>The button</b> shows the least the sale can pay: {usdFloor(dollars(live.minRaw))}, the quote less 0.50% for the price moving while it
                goes through. If less would come out, the swap stops and you keep your tokens. That is the &ldquo;or not at all&rdquo;. If the price
                has moved below it by the time you press, we build nothing and show you the new figure first.
              </p>
            )}
            <p>
              <b>Keeping is the default.</b> Nothing happens unless you press the button, and on this page pressing it only builds the transaction
              and shows it. Signing needs the wallet that holds the tokens.
            </p>
            {source.kind === "sample" && (
              <p>
                <b>No wallet pasted:</b> the transaction is built for a public wallet,{" "}
                <span className="mono">{shortAddress(signer)}</span>, so you can see it. It is never sent.
              </p>
            )}
          </div>
        </details>
      )}

      <p className="d-back">
        <a href={back}>{source.kind === "sample" ? "All holdings" : "All holdings in this wallet"}</a>
      </p>

      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{JUPITER_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
