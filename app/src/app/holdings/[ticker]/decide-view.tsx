"use client";

// No wallet signs on this page. The button asks our Solana Action for Jupiter's real mainnet sale transaction,
// then shows it decoded and labelled Not sent. Nothing on this path may read as a finished sale.
import { useEffect, useRef, useState } from "react";
import type { ActionPost, Moved } from "@/lib/actions.ts";
import { AVERAGE_LINE, buttonLabel } from "@/lib/copy.ts";
import { FRIDAY_LABEL, type Ticker, UNAVAILABLE, USDC_DECIMALS } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { dayTime, ptTime, quotedLine, routeVenues, shortAddress, tokenCount, usd, usdFloor } from "@/lib/format.ts";
import type { Holding } from "@/lib/holdings.ts";
import { NOTHING_SENT, noTransactionPanel, notSentPanel, type Panel } from "@/lib/not-sent.ts";
import { holdingsHref, type Source } from "@/lib/source.ts";
import { isStale } from "@/lib/stale.ts";
import type { Described } from "@/lib/tx.ts";
import { shareAmount } from "@/lib/share.ts";
import { Icon } from "../../glyph.tsx";
import { ShareLink } from "../../share-link.tsx";
import { Credit } from "../../credit.tsx";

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
      <h2 className="t-head">{panel.transaction ? panel.lead : panel.word}</h2>
      {!panel.transaction && <p className="t-stub">{panel.lead}</p>}
      {panel.transaction && (
        <div className="tx t-slip">
          {panel.rows.slice(0, 4).map((r) => (
            <p key={r.label} className="row">
              <span>{r.label}</span>
              <span>{r.value}</span>
            </p>
          ))}
          <p className="stamp ns-stamp">Not sent</p>
        </div>
      )}
      {panel.transaction && <p className="t-stub ns-quiet">{NOTHING_SENT}</p>}
      {panel.who && <p className="ns-who t-small">{panel.who}</p>}
      {panel.rows.length > 0 && (
        <details className="ns-raw ns-every">
          <summary>Every field</summary>
        <dl className="ns-list t-slip">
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
      {panel.notes.map((n) => (
        <p key={n} className="ns-who t-small">
          {n}
        </p>
      ))}
        </details>
      )}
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
      <h1 className="t-head head">Sell or keep?</h1>
      {!holding || !quote ? (
        <div className="state-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="print state-art" src={problem?.kind === "none" ? "/art/empty-holdings-ink@2x.webp" : "/art/error-inkwell@2x.webp"} width={140} height={140} alt="" aria-hidden="true" />
          <p className="t-stub">{problem?.kind === "none" ? `No ${ticker} in this wallet.` : "The wire\u2019s down."}</p>
          <a className="btn small ghost" href={back}>
            {problem?.kind === "none" ? "Back to the wallet" : "Try again"}
          </a>
        </div>
      ) : (
        <div className="d-tickets">
          <section className="ticket d-sell" aria-live="polite" aria-label={`Sell ${count} now`}>
            {quote.kind === "ok" && live ? (
              <>
                <p className="t-small">Sell now</p>
                <div className="figure-box" style={{ "--em": figureEm(usd(live.outUsdc)) } as React.CSSProperties}>
                  <p className="figure t-fig" key={usd(live.outUsdc)}>
                    {usd(live.outUsdc)}
                  </p>
                </div>
                {stale && (
                  <div className="stale-slip t-slip" role="status">
                    <span>
                      <span className="nowrap">{dayTime(live.quotedAt)}</span>. <span className="nowrap">Over 2 min old.</span>
                    </span>
                    <button type="button" className="btn small ghost" onClick={() => window.location.reload()}>
                      Refresh
                    </button>
                  </div>
                )}
                {live.moved && (
                  <p className="t-stub risk" role="status">
                    The price moved. Now at least {usdFloor(dollars(live.minRaw))}.
                  </p>
                )}
                <button
                  type="button"
                  className="btn sell"
                  onClick={onSell}
                  aria-disabled={build.state === "building" || undefined}
                  aria-label={build.state === "building" ? undefined : `${buttonLabel(dollars(live.minRaw))} (or not at all)`}
                >
                  {build.state === "building" ? "Building the sale" : buttonLabel(dollars(live.minRaw))}
                </button>
                <p className="t-small d-us">Not for US persons.</p>
              </>
            ) : quote.kind === "cant_sell" ? (
              <div className="state-in">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="print state-art" src="/art/state-cant-sell-v2-ink@2x.webp" width={120} height={120} alt="" aria-hidden="true" />
                <p className="t-stub risk">No buyer for this much right now.</p>
                <p className="t-small">You keep it.</p>
              </div>
            ) : (
              <div className="state-in">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="print state-art" src="/art/error-inkwell@2x.webp" width={120} height={120} alt="" aria-hidden="true" />
                <p className="t-stub">The wire&rsquo;s down.</p>
                <a className="btn small" href={holdingsHref(source, ticker)}>
                  Try again
                </a>
              </div>
            )}
          </section>
          <section className="ticket d-keep" aria-label="Keep">
            <p className="t-small">Or keep it till</p>
            <p className="t-mid">Mon 6:30 AM PT</p>
            <a className="btn ghost" href={ticketsFit && tickets ? tickets.keep : back}>
              Keep
            </a>
          </section>
        </div>
      )}
      {holding && quote?.kind === "ok" && live && !stale && holding.friday.ok && shareAmount(holding.friday.usd) !== null && (
        <p className="next-links">
          <ShareLink site={site} ticker={ticker} amount={shareAmount(holding.friday.usd) as number} quotedAt={live.quotedAt} fridayDate={fridayDate} />
        </p>
      )}

      {build.state === "shown" && (
        <section ref={panelRef} className={`not-sent${build.error ? " ns-error" : ""}`} aria-live="polite">
          <PanelView panel={build.panel} />
          {!build.error && build.panel.transaction && ticketsFit && tickets && (
            <p className="ns-who">
              <a className="btn ghost" href={tickets.notSent}>Keep till Monday</a>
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

      <Credit also={["Jupiter"]} />
    </main>
  );
}
