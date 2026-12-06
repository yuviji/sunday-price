"use client";

import { type FormEvent, useEffect, useState } from "react";
import type { Answer, Fixture } from "@/lib/answer.ts";
import { CHIP_CLOSED, CREDIT_LINES, CTA, FRIDAY_LABEL, PRICE_MOVED, TICKERS, UNAVAILABLE } from "@/lib/constants.ts";
import { ptTime, quotedLine, shares, shortAddress, usd, usdAmount, usdCompact } from "@/lib/format.ts";
import { checkAmount } from "@/lib/request.ts";
import { isStale } from "@/lib/stale.ts";

const FIXTURE_NOTE: Record<Fixture, string> = {
  unavailable: "Friday reference removed for this test. Quote is live.",
  "cant-sell": "Jupiter's no-route reply replayed for this test.",
  "api-error": "Jupiter outage simulated for this test.",
  stale: "Clock moved 3 minutes ahead for this test. Quote is live.",
};

const DEX_NAMES: Record<string, string> = { "raydium-clmm": "Raydium", raydium: "Raydium", orca: "Orca", meteora: "Meteora" };

function Icon({ kind }: { kind: "blocked" | "offline" | "clock" }) {
  const paths = {
    blocked: <><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></>,
    offline: <><path d="M12 8v5" /><path d="M12 16.5v.5" /><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  };
  return (
    <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[kind]}
    </svg>
  );
}

function movedLine(gap: number, amount: number): string {
  if (Math.abs(gap) < 0.005) return `Same as Friday's ${usdAmount(amount)}.`;
  return `${usd(Math.abs(gap))} ${gap < 0 ? "less" : "more"} than Friday's ${usdAmount(amount)}. ${PRICE_MOVED}.`;
}

function liquidityText({ pool }: Answer): string {
  if (pool.which === "missing") return `Missing right now: ${pool.detail}.`;
  const held = pool.info.reserveUsd === null ? "an amount GeckoTerminal didn't report" : usdCompact(pool.info.reserveUsd);
  if (pool.which === "route") return `${held} in ${pool.info.name} on ${DEX_NAMES[pool.info.dex] ?? pool.info.dex}, per GeckoTerminal.`;
  const skipped = pool.routeLabel ? `GeckoTerminal doesn't list the ${pool.routeLabel} pool Jupiter used. ` : "";
  return `${skipped}The deepest ${pool.info.name} pool holds ${held}, per GeckoTerminal.`;
}

function sellingText({ quote, friday, ticker, pool }: Answer): string {
  const which = friday.ok ? "those" : "that";
  switch (quote.kind) {
    case "ok":
      return `A live Jupiter quote to sell ${which} ${ticker} for USDC, a dollar stablecoin${pool.routeLabel ? `, routed through ${pool.routeLabel}` : ""}. A quote only: nothing is bought or sold.`;
    case "cant_sell":
      return `Jupiter was asked to sell ${which} ${ticker} for USDC and found no way to do it. Nothing is bought or sold here.`;
    default:
      return "We ask Jupiter for a live quote to sell for USDC, a dollar stablecoin. It didn't answer this time.";
  }
}

function ErrorVerdict({ message, onRetry, pending }: { message: string; onRetry: () => void; pending: boolean }) {
  return (
    <div className="verdict verdict-error">
      <p className="verdict-word"><Icon kind="offline" />{message}</p>
      <button type="button" className="secondary" onClick={onRetry} disabled={pending}>Retry</button>
    </div>
  );
}

/** The hero slot: the dollars, Can't sell with its reason, or what went wrong with a Retry. */
function Result({ answer, onRetry, pending }: { answer: Answer; onRetry: () => void; pending: boolean }) {
  const { quote, amount, gapUsd } = answer;
  switch (quote.kind) {
    case "ok": {
      const figure = usd(quote.outUsdc);
      return (
        <>
          <p className="figure" style={{ "--chars": figure.length } as React.CSSProperties}>{figure}</p>
          {gapUsd !== null && <p className="moved">{movedLine(gapUsd, amount)}</p>}
        </>
      );
    }
    case "cant_sell":
      return (
        <div className="verdict verdict-risk">
          <p className="verdict-word"><Icon kind="blocked" />Can't sell</p>
          <p className="verdict-reason">{quote.reason}</p>
        </div>
      );
    case "unavailable":
      return <ErrorVerdict message="Couldn't get a quote from Jupiter right now." onRetry={onRetry} pending={pending} />;
    case "not_sized":
      return <ErrorVerdict message={quote.detail} onRetry={onRetry} pending={pending} />;
  }
}

export function AnswerView({ initial }: { initial: Answer }) {
  const [answer, setAnswer] = useState(initial);
  const [text, setText] = useState(String(initial.amount));
  const [pending, setPending] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [reachError, setReachError] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const { ticker, amount, friday, quote, session, fixture } = answer;

  async function load(next: number) {
    setPending(true);
    setInputError(null);
    try {
      const params = new URLSearchParams({ ticker, amount: String(next) });
      if (fixture) params.set("state", fixture);
      const res = await fetch(`/api/answer?${params}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setInputError(typeof body?.error === "string" ? body.error : "Something went wrong. Try again.");
        return;
      }
      setAnswer(body as Answer);
      setReachError(false);
      setNow(Date.now());
      const url = new URL(window.location.href);
      url.searchParams.set("amount", String(next));
      window.history.replaceState(null, "", url);
    } catch {
      setReachError(true);
    } finally {
      setPending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const checked = checkAmount(text);
    if (!checked.ok) {
      setInputError(checked.message);
      return;
    }
    void load(checked.amount);
  }

  const clock = now === null ? null : now + (fixture === "stale" ? 3 * 60_000 : 0);
  const quoted = quote.kind === "ok" || quote.kind === "cant_sell";
  const stale = clock !== null && quoted && isStale(quote.quotedAt, clock);

  return (
    <main className="page">
      {fixture && <p className="test-tag">TEST STATE · {FIXTURE_NOTE[fixture]}</p>}

      <header className="top">
        {answer.coin?.image ? <img className="coin" src={answer.coin.image} alt="" width={28} height={28} /> : <span className="coin coin-empty" aria-hidden="true" />}
        <span className="coin-name">{answer.coin?.name ?? ticker}</span>
      </header>

      <section className={`answer${pending ? " is-pending" : ""}`} aria-live="polite" aria-busy={pending}>
        {stale && (
          <div className="banner" role="status">
            <Icon kind="clock" />
            <span>This quote is more than 2 minutes old.</span>
            <button type="button" className="link-button" onClick={() => load(amount)} disabled={pending}>Refresh</button>
          </div>
        )}

        <p className="then">
          <b>{ticker}</b>
          {friday.ok ? `On Friday this was ${usdAmount(amount)}.` : UNAVAILABLE}
        </p>
        <div className="now-row">
          <p className="now">{friday.ok ? "Sell it now:" : `Sell ${usdAmount(amount)} of ${ticker} now:`}</p>
          {!session.regularHoursOpen && <span className="chip">{CHIP_CLOSED}</span>}
        </div>

        {reachError ? (
          <ErrorVerdict message="Couldn't reach this page's server." onRetry={() => load(amount)} pending={pending} />
        ) : (
          <Result answer={answer} onRetry={() => load(amount)} pending={pending} />
        )}

        <div className="notes">
          {friday.ok && <p>{FRIDAY_LABEL}</p>}
          {quoted && !reachError && <p>{quotedLine(quote.quotedAt)}</p>}
        </div>
      </section>

      <form className="ask" onSubmit={onSubmit} noValidate>
        <label htmlFor="amount">{friday.ok ? "Put in on Friday" : "Amount to sell"}</label>
        <div className="ask-row">
          <div className={`field${inputError ? " field-error" : ""}`}>
            <span aria-hidden="true">$</span>
            <input
              id="amount"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={inputError ? true : undefined}
              aria-describedby={inputError ? "amount-error" : undefined}
            />
          </div>
          <button type="submit" disabled={pending}>{CTA}</button>
        </div>
        {inputError && <p id="amount-error" className="ask-error" role="alert">{inputError}</p>}
      </form>

      <section className="how" aria-labelledby="how-title">
        <h2 id="how-title">How we got this number</h2>
        <dl>
          {friday.ok ? (
            <>
              <div>
                <dt>Friday's price</dt>
                <dd>
                  {usd(friday.priceUiShare)} per share. The last on-chain trade at or before 1:00 PM PT ({ptTime(friday.candleStartPt)}), GeckoTerminal minute candle, {friday.pool.name} pool ({shortAddress(friday.pool.address)}), after the xStock multiplier.
                </dd>
              </div>
              <div>
                <dt>What {usdAmount(amount)} bought</dt>
                <dd>{shares(friday.shares)} {ticker} at that price.</dd>
              </div>
            </>
          ) : (
            <div>
              <dt>Friday's price</dt>
              <dd>
                We couldn't confirm an on-chain trade for {ticker} between 12:55 and 1:00 PM PT on Friday, so we don't show a Friday number. The sale below is sized at CoinGecko's price now{answer.sharesNow !== null ? `: ${shares(answer.sharesNow)} ${ticker}` : ""}.
              </dd>
            </div>
          )}
          <div>
            <dt>Selling it now</dt>
            <dd>
              {sellingText(answer)}
            </dd>
          </div>
          <div>
            <dt>Liquidity</dt>
            <dd>
              How much money is in the pool you'd sell into. {liquidityText(answer)}
            </dd>
          </div>
          <div>
            <dt>CoinGecko price now</dt>
            <dd>
              {answer.coin?.priceUsd != null
                ? `${usd(answer.coin.priceUsd)} per share. A cross-check, not what a sale pays.`
                : `Missing right now${answer.coinMissing ? `: ${answer.coinMissing}` : ""}.`}
            </dd>
          </div>
        </dl>
      </section>

      <nav className="names" aria-label="Other names">
        {TICKERS.map((t) => (
          <a key={t} href={`/${t}${amount !== 100 ? `?amount=${amount}` : ""}`} aria-current={t === ticker ? "page" : undefined}>{t}</a>
        ))}
      </nav>

      <footer className="credit">
        {CREDIT_LINES.map((line) => <p key={line}>{line}</p>)}
      </footer>
    </main>
  );
}
