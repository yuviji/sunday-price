"use client";

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Answer, Fixture } from "@/lib/answer.ts";
import { deepestPoolLine, nextStep, noFridayLine, sellLabel } from "@/lib/copy.ts";
import { CHIP_CLOSED, CREDIT_LINES, CTA, FRIDAY_LABEL, NOT_FOR_US, TICKERS, UNAVAILABLE } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { checkedLine, dayTime, ptTime, quotedLine, routeVenues, shares, usd, usdAmount, usdCompact } from "@/lib/format.ts";
import { gapLines } from "@/lib/gap.ts";
import { checkAmount } from "@/lib/request.ts";
import { isStale } from "@/lib/stale.ts";
import { shareAmount } from "@/lib/share.ts";
import { Icon } from "../glyph.tsx";
import { ShareLink } from "../share-link.tsx";
import { Rise } from "../rise.tsx";
import { openFold } from "../fold.ts";

const FIXTURE_NOTE: Record<Fixture, string> = {
  unavailable: "Friday reference removed for this test. Quote is live.",
  "cant-sell": "Jupiter's no-route reply replayed for this test.",
  "api-error": "Jupiter outage simulated for this test.",
  stale: "Clock moved 3 minutes ahead for this test. Quote is live.",
};

const DEX_NAMES: Record<string, string> = { "raydium-clmm": "Raydium", raydium: "Raydium", orca: "Orca", meteora: "Meteora" };
/** GeckoTerminal's dex id as a name: "hadron" → "Hadron", "some-dex" → "Some Dex". */
const dexName = (id: string) => DEX_NAMES[id] ?? id.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

const poolUrl = (address: string) => `https://www.geckoterminal.com/solana/pools/${address}`;

function Pool({ address, name }: { address: string; name: string }) {
  return <a href={poolUrl(address)}>{name} pool</a>;
}

/** Times ("9:56 PM PT", "Saturday 11:22 PM PT") as nowrap spans, so they never split across lines. */
const UNBROKEN = /((?:(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day )?\d{1,2}:\d{2} [AP]M PT)/g;
function keepTogether(text: string): ReactNode {
  return text.split(UNBROKEN).map((part, i) => (i % 2 ? <span key={i} className="nowrap">{part}</span> : part));
}

/** Under the figure once the quote (or check) is over 2 minutes old: when it was asked, and a Refresh. */
function Stale({ time, onRefresh, pending }: { time: string; onRefresh: () => void; pending: boolean }) {
  return (
    <div className="stale" role="status">
      <Icon kind="clock" />
      <span>{keepTogether(time)}. <span className="nowrap">Over 2 minutes old.</span></span>
      <button type="button" onClick={onRefresh} aria-disabled={pending || undefined}>Refresh</button>
    </div>
  );
}

function NoQuote({ reason, onRetry, pending }: { reason: string; onRetry: () => void; pending: boolean }) {
  return (
    <div className="verdict verdict-error">
      <p className="verdict-word"><Icon kind="offline" />No quote right now</p>
      <p className="verdict-reason">{reason}</p>
      <button type="button" className="secondary" onClick={onRetry} aria-disabled={pending || undefined}>Try again</button>
    </div>
  );
}

/** The one comparison that matters, as a chip under the figure: up or down against Friday. */
function Delta({ diff }: { diff: number }) {
  const cents = Math.round(diff * 100) / 100;
  const down = cents < 0;
  const text = `${usd(Math.abs(cents))} ${cents === 0 ? "same as" : down ? "under" : "over"} Friday`;
  return (
    <p className={`delta${down ? " is-down" : ""}`}>
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d={down ? "M1 3h10L6 10z" : "M1 9h10L6 2z"} fill="currentColor" />
      </svg>
      {text}
    </p>
  );
}

/** The hero slot: the dollars, Can’t sell with its reason, or why there is no quote, with a way to try again. */
function Result({ answer, stale, reload, pending }: { answer: Answer; stale: boolean; reload: () => void; pending: boolean }) {
  const { quote, friday, amount } = answer;
  switch (quote.kind) {
    case "ok": {
      const figure = usd(quote.outUsdc);
      return (
        <>
          <p className="now">{sellLabel(friday.ok, amount)}</p>
          <div className="figure-box" style={{ "--em": figureEm(figure) } as React.CSSProperties}>
            <p className="figure" key={figure}>
              <Rise text={figure} />
            </p>
          </div>
          {friday.ok && typeof amount === "number" && <Delta diff={quote.outUsdc - amount} />}
          <p className="cg-mark">
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">Data by CoinGecko API</a>
          </p>
          {stale && <Stale time={dayTime(quote.quotedAt)} onRefresh={reload} pending={pending} />}
        </>
      );
    }
    case "cant_sell": {
      const next = nextStep(quote.code);
      return (
        <>
          <div className="verdict verdict-risk">
            {/* eslint-disable-next-line @next/next/no-img-element */}
<img className="state-art" src="/art/cant-sell.webp" width={512} height={512} alt="" aria-hidden="true" />
            <p className="verdict-word"><Icon kind="blocked" />Can’t sell</p>
            <p className="verdict-reason">{quote.reason}</p>
            {next && <p className="verdict-next">{next}</p>}
          </div>
          {stale && <Stale time={dayTime(quote.quotedAt)} onRefresh={reload} pending={pending} />}
        </>
      );
    }
    case "unavailable":
      return <NoQuote reason="We asked Jupiter for a price and it didn't answer. Your amount is fine." onRetry={reload} pending={pending} />;
    case "not_sized":
      return <NoQuote reason={quote.detail} onRetry={reload} pending={pending} />;
  }
}

/** When Jupiter was asked, for the fine print. Null when it gave no quote and no no-route reply. */
function askedLine(quote: Answer["quote"]): string | null {
  if (quote.kind === "ok") return `${quotedLine(quote.quotedAt)} · Jupiter`;
  if (quote.kind === "cant_sell") return checkedLine(quote.quotedAt);
  return null;
}

/**
 * The fine print under the hero, one source per line: the gap lines (Jupiter total, CoinGecko move, Jupiter
 * impact), Friday's label with the trade it comes from, and when Jupiter was asked.
 */
function Fine({ answer, offline }: { answer: Answer; offline: boolean }) {
  const { ticker, amount, friday, quote, gap, session } = answer;
  const stamp = offline ? null : askedLine(quote);
  const closed = !session.regularHoursOpen;
  return (
    <div className="fine">
      {!offline && quote.kind === "ok" && gap && (
        <p className="gap">
          {gapLines(gap, amount).map((line) => <span key={line}>{line}</span>)}
        </p>
      )}
      {friday.ok ? (
        <p>
          {FRIDAY_LABEL}
          <br />
          <a href={poolUrl(friday.pool.address)}>Traded {keepTogether(ptTime(friday.candleStartPt))} · GeckoTerminal</a>
        </p>
      ) : (
        <p>{usdAmount(amount)} of {ticker} at CoinGecko's price now</p>
      )}
      {(stamp || closed) && (
        <p className="when">
          {stamp && <span>{keepTogether(stamp)}</span>}
          {closed && <span className="chip">{CHIP_CLOSED}</span>}
        </p>
      )}
    </div>
  );
}

/** The steps behind the figure, in short plain sentences. */
function How({ answer }: { answer: Answer }) {
  const { friday, quote, ticker, amount, pool, coin } = answer;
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
      const [before, after] = deepestPoolLine(pool.look, pool.info.checkedAt, size);
      liquidity = <>{keepTogether(before)} {link} {after}</>;
    }
  }
  items.push({ lead: "Liquidity", body: <>is the money in a pool, ready to pay sellers. The more there is, the less one sale moves the price. {liquidity}</> });

  items.push(
    coin?.priceUsd != null
      ? { lead: `CoinGecko's price now: ${usd(coin.priceUsd)} a share.`, body: "A check on the quote, not what a sale pays." }
      : { lead: "CoinGecko's price now", body: `is missing. ${answer.coinMissing ?? ""}`.trim() },
  );

  return (
    <div className="how">
      {items.map((item) => (
        <p key={item.lead}>
          <b>{item.lead}</b> {item.body}
        </p>
      ))}
    </div>
  );
}

/** What the box shows for an amount: "1,000,000", "12.50". */
const amountText = (amount: number) => usdAmount(amount).slice(1);

export function AnswerView({ initial, site, fridayDate }: { initial: Answer; site: string; fridayDate: string | null }) {
  const [answer, setAnswer] = useState(initial);
  const [text, setText] = useState(amountText(initial.amount));
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [reachError, setReachError] = useState(false);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const { ticker, amount, friday, quote, fixture } = answer;

  /** typed: what was in the box when it was submitted; once the answer lands it is reformatted, unless edited since. */
  async function load(next: number, typed?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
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
      if (typed !== undefined) setText((current) => (current === typed ? amountText((body as Answer).amount) : current));
      setReachError(false);
      setNow(Date.now());
      const url = new URL(window.location.href);
      url.searchParams.set("amount", String(next));
      window.history.replaceState(null, "", url);
    } catch {
      setReachError(true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const checked = checkAmount(text);
    if (!checked.ok) {
      setInputError(checked.message);
      return;
    }
    void load(checked.amount, text);
  }

  const clock = now === null ? null : now + (fixture === "stale" ? 3 * 60_000 : 0);
  const quoted = quote.kind === "ok" || quote.kind === "cant_sell";
  const stale = clock !== null && quoted && isStale(quote.quotedAt, clock);
  const reload = () => load(amount);
  const keep = amount !== 100 ? `?amount=${amount}` : "";

  return (
    <main className="page">
      {fixture && <p className="test-tag">TEST STATE · {FIXTURE_NOTE[fixture]}</p>}

      <div className="hero">
        <h1 className="top">
          {answer.coin?.image ? <img className="coin" src={answer.coin.image} alt={answer.coin.name ?? ""} width={32} height={32} /> : <span className="coin coin-empty" aria-hidden="true" />}
          <span>{ticker}</span>
        </h1>

        <div className="core">
          <section className={`answer${pending ? " is-pending" : ""}`} aria-live="polite" aria-busy={pending}>
            <p className="then">{friday.ok ? `Friday: ${usdAmount(amount)}` : UNAVAILABLE}</p>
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
              <button type="submit" aria-disabled={pending || undefined}>{CTA}</button>
            </div>
            {inputError && <p id="amount-error" className="ask-error" role="alert">{inputError}</p>}
          </form>

          <div className="links">
            <a className="more" href="#fine" onClick={() => openFold("fine")}>How we got this number</a>
            {friday.ok && quote.kind === "ok" && !stale && !pending && !reachError && shareAmount(amount) === amount && (
              <ShareLink site={site} ticker={ticker} amount={amount} quotedAt={quote.quotedAt} fridayDate={fridayDate} sig={answer.share} />
            )}
            {answer.keepTicket && !stale && !pending && !reachError && (
              <a className="more" href={answer.keepTicket}>Keep it, and get Monday&apos;s receipt</a>
            )}
          </div>
        </div>
      </div>

      <details className="fine-print" id="fine">
        <summary><h2 id="fine-title">How we got this number</h2></summary>
        <Fine answer={answer} offline={reachError} />
        <How answer={answer} />
      </details>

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
      <p className="s-more">
        <a href={`/stocks/${ticker}`}>What $1,000 to $100,000 of {ticker} pays</a>
        <a href="/stocks">Every stock token on Solana</a>
      </p>

      <div className="credit">
        {CREDIT_LINES.map((line) => <p key={line}>{line}</p>)}
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
