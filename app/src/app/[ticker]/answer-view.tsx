"use client";

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { Answer, Fixture } from "@/lib/answer.ts";
import { nextStep, noFridayLine } from "@/lib/copy.ts";
import { CHIP_CLOSED, CREDIT_LINES, CTA, FRIDAY_LABEL, TICKERS, UNAVAILABLE } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { checkedLine, ptTime, quotedLine, routeVenues, shares, usd, usdAmount, usdCompact } from "@/lib/format.ts";
import { type Gap, gapLines, SIGNED_USD } from "@/lib/gap.ts";
import { checkAmount } from "@/lib/request.ts";
import { isStale } from "@/lib/stale.ts";

const FIXTURE_NOTE: Record<Fixture, string> = {
  unavailable: "Friday reference removed for this test. Quote is live.",
  "cant-sell": "Jupiter's no-route reply replayed for this test.",
  "api-error": "Jupiter outage simulated for this test.",
  stale: "Clock moved 3 minutes ahead for this test. Quote is live.",
};

const DEX_NAMES: Record<string, string> = { "raydium-clmm": "Raydium", raydium: "Raydium", orca: "Orca", meteora: "Meteora" };
/** GeckoTerminal's dex id as a name: "hadron" → "Hadron", "some-dex" → "Some Dex". */
const dexName = (id: string) => DEX_NAMES[id] ?? id.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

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

/** At or above this Jupiter price impact (percent), the liquidity note says the sale is more than the route can pay for. */
const BIG_SALE_PCT = 1;

const poolUrl = (address: string) => `https://www.geckoterminal.com/solana/pools/${address}`;

function Pool({ address, name }: { address: string; name: string }) {
  return <a href={poolUrl(address)}>{name} pool</a>;
}

/** Times ("9:56 PM PT") and signed amounts ("−$3.48") as nowrap spans, so they never split across lines. */
const UNBROKEN = new RegExp(`(\\d{1,2}:\\d{2} [AP]M PT|${SIGNED_USD.source})`, "g");
function keepTogether(text: string): ReactNode {
  return text.split(UNBROKEN).map((part, i) => (i % 2 ? <span key={i} className="nowrap">{part}</span> : part));
}

function Moved({ gap, amount }: { gap: Gap; amount: number }) {
  return (
    <p className={`moved${gap.kind === "split" ? " moved-split" : ""}`}>
      {gapLines(gap, amount).map((line) => <span key={line}>{keepTogether(line)}</span>)}
    </p>
  );
}

/** When it was quoted (or checked), or (once that is over 2 minutes old) the same with a Refresh. */
function Stamp({ line, stale, onRefresh, pending }: { line: string; stale: boolean; onRefresh: () => void; pending: boolean }) {
  if (!stale) return <p className="stamp">{keepTogether(line)}</p>;
  return (
    <div className="stamp stamp-stale" role="status">
      <Icon kind="clock" />
      <span>{keepTogether(line)}. Over 2 minutes old.</span>
      <button type="button" onClick={onRefresh} disabled={pending}>Refresh</button>
    </div>
  );
}

function NoQuote({ reason, onRetry, pending }: { reason: string; onRetry: () => void; pending: boolean }) {
  return (
    <div className="verdict verdict-error">
      <p className="verdict-word"><Icon kind="offline" />No quote right now</p>
      <p className="verdict-reason">{reason}</p>
      <button type="button" className="secondary" onClick={onRetry} disabled={pending}>Try again</button>
    </div>
  );
}

/** The hero slot: the dollars, Can't sell with its reason, or why there is no quote, with a way to try again. */
function Result({ answer, stale, reload, pending }: { answer: Answer; stale: boolean; reload: () => void; pending: boolean }) {
  const { quote, amount, gap } = answer;
  switch (quote.kind) {
    case "ok": {
      const figure = usd(quote.outUsdc);
      return (
        <>
          <div className="figure-box" style={{ "--em": figureEm(figure) } as React.CSSProperties}>
            <p className="figure">{figure}</p>
          </div>
          <Stamp line={`${quotedLine(quote.quotedAt)} · Jupiter`} stale={stale} onRefresh={reload} pending={pending} />
          {gap && <Moved gap={gap} amount={amount} />}
        </>
      );
    }
    case "cant_sell": {
      const next = nextStep(quote.code);
      return (
        <>
          <div className="verdict verdict-risk">
            <p className="verdict-word"><Icon kind="blocked" />Can't sell</p>
            <p className="verdict-reason">{quote.reason}</p>
            {next && <p className="verdict-next">{next}</p>}
          </div>
          <Stamp line={checkedLine(quote.quotedAt)} stale={stale} onRefresh={reload} pending={pending} />
        </>
      );
    }
    case "unavailable":
      return <NoQuote reason="We asked Jupiter for a price and it didn't answer. Your amount is fine." onRetry={reload} pending={pending} />;
    case "not_sized":
      return <NoQuote reason={quote.detail} onRetry={reload} pending={pending} />;
  }
}

/** "How we got this number": a footnote under the answer, in short plain sentences. */
function How({ answer }: { answer: Answer }) {
  const { friday, quote, ticker, amount, pool, coin, gap } = answer;
  const bag = friday.ok ? `${shares(friday.shares)} ${ticker}` : answer.sharesNow !== null ? `${shares(answer.sharesNow)} ${ticker}` : ticker;
  const items: { lead: string; body: ReactNode }[] = [];

  if (friday.ok) {
    items.push({
      lead: `Friday's price: ${usd(friday.priceUiShare)} a share.`,
      body: (
        <>
          The last {ticker} trade on Solana before 1:00 PM PT Friday came at {ptTime(friday.candleStartPt)}. The price is from GeckoTerminal's one-minute data for the <Pool address={friday.pool.address} name={friday.pool.name} />, adjusted for the xStock multiplier.
        </>
      ),
    });
    items.push({ lead: `${usdAmount(amount)} bought ${bag}`, body: "at that price." });
  } else {
    const why = noFridayLine(ticker, friday.noTrade);
    items.push({
      lead: "No Friday price.",
      body: answer.sharesNow !== null ? `${why} So we ask Jupiter about ${usdAmount(amount)} worth at CoinGecko's price now: ${bag}.` : why,
    });
  }

  const venues = quote.kind === "ok" ? routeVenues(quote.route) : "";
  const route = venues ? ` This quote goes through ${venues}.` : "";
  items.push({
    lead: "Selling it now.",
    body:
      quote.kind === "ok"
        ? `We ask Jupiter what ${bag} sells for in USDC, a digital dollar. Jupiter looks across Solana's exchanges for the best price.${route} It's only a quote. Nothing is bought or sold.`
        : quote.kind === "cant_sell"
          ? `We asked Jupiter to sell ${bag} for USDC, a digital dollar. It found no way to do it. Nothing is bought or sold here.`
          : "We ask Jupiter for a live quote in USDC, a digital dollar. It didn't answer this time.",
  });

  let liquidity: ReactNode;
  if (pool.which === "missing") {
    liquidity = pool.detail;
  } else {
    const link = <Pool address={pool.info.address} name={pool.info.name} />;
    const size = pool.info.reserveUsd === null ? null : usdCompact(pool.info.reserveUsd);
    if (pool.which === "route") {
      const venue = pool.label && pool.label !== "unknown" ? pool.label : dexName(pool.info.dex);
      liquidity = <>GeckoTerminal says the {venue} {link} on this route holds {size}.</>;
    } else {
      const noRoute = pool.onRoute ? "GeckoTerminal doesn't say how much the pools on this route hold. " : "";
      liquidity =
        size === null ? (
          <>{noRoute}GeckoTerminal doesn't say how much the deepest {link} holds.</>
        ) : (
          <>{noRoute}{pool.onRoute ? "It says" : "GeckoTerminal says"} the deepest {link} holds {size}.</>
        );
    }
  }
  const bigSale = gap?.kind === "split" && gap.impactPct >= BIG_SALE_PCT ? " This sale is more than the pools on its route can pay for at today's price." : "";
  items.push({ lead: "Liquidity", body: <>is the money in a pool, ready to pay sellers. The more there is, the less one sale moves the price. {liquidity}{bigSale}</> });

  items.push(
    coin?.priceUsd != null
      ? { lead: `CoinGecko's price now: ${usd(coin.priceUsd)} a share.`, body: "A check on the quote, not what a sale pays." }
      : { lead: "CoinGecko's price now", body: `is missing. ${answer.coinMissing ?? ""}`.trim() },
  );

  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">How we got this number</h2>
      {items.map((item) => (
        <p key={item.lead}>
          <b>{item.lead}</b> {item.body}
        </p>
      ))}
    </section>
  );
}

export function AnswerView({ initial }: { initial: Answer }) {
  const [answer, setAnswer] = useState(initial);
  const [text, setText] = useState(initial.amount.toLocaleString("en-US"));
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
  const reload = () => load(amount);
  const keep = amount !== 100 ? `?amount=${amount}` : "";

  return (
    <main className="page">
      {fixture && <p className="test-tag">TEST STATE · {FIXTURE_NOTE[fixture]}</p>}

      <header className="top">
        {answer.coin?.image ? <img className="coin" src={answer.coin.image} alt="" width={28} height={28} /> : <span className="coin coin-empty" aria-hidden="true" />}
        <span>{answer.coin?.name ?? ticker}</span>
      </header>

      <section className={`answer${pending ? " is-pending" : ""}`} aria-live="polite" aria-busy={pending}>
        <div className="then">
          <b>{ticker}</b>
          {friday.ok ? (
            <>
              <p>On Friday this was {usdAmount(amount)}.</p>
              <p className="stamp">{FRIDAY_LABEL}</p>
              <p className="stamp">
                <a href={poolUrl(friday.pool.address)}>Traded {keepTogether(ptTime(friday.candleStartPt))} · GeckoTerminal</a>
              </p>
            </>
          ) : (
            <>
              <p>{UNAVAILABLE}</p>
              <p className="stamp">{usdAmount(amount)} of {ticker} at today's price</p>
            </>
          )}
        </div>
        <div className="now-row">
          <p className="now">Sell it now:</p>
          {!session.regularHoursOpen && <span className="chip">{CHIP_CLOSED}</span>}
        </div>

        {reachError ? (
          <NoQuote reason="We couldn't reach this page's server. Check your connection." onRetry={reload} pending={pending} />
        ) : (
          <Result answer={answer} stale={stale} reload={reload} pending={pending} />
        )}
      </section>

      <form className="ask" onSubmit={onSubmit} noValidate>
        <label htmlFor="amount">{friday.ok ? "If you'd put in this much on Friday" : "Dollars to sell"}</label>
        <div className="ask-row">
          <div className={`field${inputError ? " field-error" : ""}`}>
            <span aria-hidden="true">$</span>
            <input
              id="amount"
              name="amount"
              inputMode="decimal"
              enterKeyHint="go"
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

      <nav className="names" aria-labelledby="names-title">
        <p id="names-title">Try another stock</p>
        <ul>
          {TICKERS.map((t) => (
            <li key={t}>
              {t === ticker ? <span aria-current="page">{t}</span> : <a href={`/${t}${keep}`}>{t}</a>}
            </li>
          ))}
        </ul>
      </nav>

      <div className="credit">
        {CREDIT_LINES.map((line) => <p key={line}>{line}</p>)}
      </div>

      <How answer={answer} />
    </main>
  );
}
