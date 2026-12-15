"use client";

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Answer } from "@/lib/answer.ts";
import { deepestPoolLine, nextStep, noFridayLine } from "@/lib/copy.ts";
import { CHIP_CLOSED, CTA, TICKERS } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { checkedLine, dayTime, ptTime, quotedLine, routeVenues, shares, shortDayTime, usd, usdAmount, usdCompact } from "@/lib/format.ts";
import { gapLines } from "@/lib/gap.ts";
import { checkAmount } from "@/lib/request.ts";
import { isStale } from "@/lib/stale.ts";
import { shareAmount } from "@/lib/share.ts";
import { pointerFocus } from "@/lib/pointer-focus.ts";
import { ShareLink } from "../share-link.tsx";
import { Credit } from "../credit.tsx";
import { Flip } from "../flip.tsx";
import { MarketHead } from "../market-head.tsx";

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

/** A slip stuck to the ticket's top edge once the quote (or check) is over 2 minutes old: when it was asked, and Refresh. */
function Stale({ time, onRefresh, pending }: { time: string; onRefresh: () => void; pending: boolean }) {
  return (
    <div className="stale-slip t-slip" role="status">
      <span>{keepTogether(time)}. <span className="nowrap">Over 2 min old.</span></span>
      <button type="button" className="btn small ghost" onClick={onRefresh} aria-disabled={pending || undefined}>Refresh</button>
    </div>
  );
}

function NoQuote({ onRetry, pending }: { onRetry: () => void; pending: boolean }) {
  return (
    <div className="state-in">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="print state-art" src="/art/error-inkwell@2x.webp" width={120} height={120} alt="" aria-hidden="true" />
      <p className="t-stub">The wire&rsquo;s down.</p>
      <button type="button" className="btn small" onClick={onRetry} aria-disabled={pending || undefined}>Try again</button>
    </div>
  );
}

/** The ticket's main side: the figure, no buyer, or the wire being down. */
function Result({ answer, reload, pending, onTry }: { answer: Answer; reload: () => void; pending: boolean; onTry: (amount: number) => void }) {
  const { quote, amount } = answer;
  switch (quote.kind) {
    case "ok": {
      const figure = usd(quote.outUsdc);
      return (
        <>
          <p className="sells">
            <span className="sells-w">sells for</span>
            <span className="figure-box" style={{ "--em": figureEm(figure) } as React.CSSProperties}>
              <span className="figure t-fig" key={figure}>{figure}</span>
            </span>
            <span className="sells-w">right now</span>
          </p>
        </>
      );
    }
    case "cant_sell": {
      if (quote.code === "TOO_BIG") {
        const smaller = amount > 10_000 ? 10_000 : 1_000;
        return (
          <div className="state-in">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="print state-art" src="/art/state-cant-sell-v2-ink@2x.webp" width={120} height={120} alt="" aria-hidden="true" />
            <p className="t-stub risk">Too big for today&rsquo;s market.</p>
            <p className="t-small">No one on Solana can buy {usdAmount(amount)} of {answer.ticker} right now.</p>
            <button type="button" className="btn small" onClick={() => onTry(smaller)} aria-disabled={pending || undefined}>Try {usdAmount(smaller)}</button>
          </div>
        );
      }
      const next = nextStep(quote.code, amount);
      return (
        <div className="state-in">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="print state-art" src="/art/state-cant-sell-v2-ink@2x.webp" width={120} height={120} alt="" aria-hidden="true" />
          <p className="t-stub risk">No buyer for {usdAmount(amount)} right now.</p>
          {next && <p className="t-small">{next}</p>}
        </div>
      );
    }
    case "unavailable":
    case "not_sized":
      return <NoQuote onRetry={reload} pending={pending} />;
  }
}

/** The press loop while Jupiter is asked (M11). Reduced motion shows its end frame. */
function Press() {
  return (
    <div className="press" role="status">
      <video className="print press-loop" width={96} height={96} autoPlay loop muted playsInline preload="none" poster="/art/loading-press-poster.webp" aria-hidden="true">
        <source src="/art/loading-press.webm" type="video/webm" />
        <source src="/art/loading-press.mp4" type="video/mp4" />
      </video>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="print press-end" src="/art/loading-press-end.webp" width={96} height={96} alt="" aria-hidden="true" />
      <p className="t-small">Asking for a price</p>
    </div>
  );
}

/** Up or down against the reference day, in words. Never a colour. */
function deltaLine(diff: number, day: string): string {
  const cents = Math.round(diff * 100) / 100;
  if (cents === 0) return `Same as ${day}`;
  return `You're ${cents < 0 ? "down" : "up"} ${usd(Math.abs(cents))}`;
}

/** The stub's gap in plain words: "$13.14 less", "$2.10 more". */
function gapWords(diff: number): string {
  const cents = Math.round(diff * 100) / 100;
  if (cents === 0) return "No change";
  return `${usd(Math.abs(cents))} ${cents < 0 ? "less" : "more"}`;
}

/** The reference is the committed on-chain price at 1:00 PM PT on one dated Friday, so it is named by its date. */
const refDay = (fridayDate: string | null) => fridayDate ?? "reference";

/** When Jupiter was asked, for the fine print. Null when it gave no quote and no no-route reply. */
function askedLine(quote: Answer["quote"]): string | null {
  if (quote.kind === "ok") return `${quotedLine(quote.quotedAt)} by Jupiter.`;
  if (quote.kind === "cant_sell") return checkedLine(quote.quotedAt);
  return null;
}

/**
 * The fine print under the hero, one source per line: the gap lines (Jupiter total, CoinGecko move, Jupiter
 * impact), Friday's label with the trade it comes from, and when Jupiter was asked.
 */
function Fine({ answer, offline, day }: { answer: Answer; offline: boolean; day: string }) {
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
          On-chain price at 1:00 PM PT on {day}
          <br />
          <a href={poolUrl(friday.pool.address)}>Last trade at {keepTogether(ptTime(friday.candleStartPt))}, from GeckoTerminal</a>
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
function How({ answer, day }: { answer: Answer; day: string }) {
  const { friday, quote, ticker, amount, pool, coin } = answer;
  const bag = friday.ok ? `${shares(friday.shares)} ${ticker}` : answer.sharesNow !== null ? `${shares(answer.sharesNow)} ${ticker}` : ticker;
  const items: { lead: string; body: ReactNode }[] = [];

  if (friday.ok) {
    items.push({
      lead: `${day} price: ${usd(friday.priceUiShare)} a share.`,
      body: (
        <>
          The last {ticker} trade on Solana before 1:00 PM PT on Friday, {day}, came at {ptTime(friday.candleStartPt)}. The price is from GeckoTerminal's one-minute data for the <Pool address={friday.pool.address} name={friday.pool.name} />, adjusted for the xStock multiplier.
        </>
      ),
    });
    items.push({ lead: `${usdAmount(amount)} bought ${bag}`, body: "at that price." });
  } else {
    const why = noFridayLine(ticker, friday.noTrade, day);
    items.push({
      lead: `No ${day} price.`,
      body: answer.sharesNow !== null ? `${why} So we ask Jupiter about ${usdAmount(amount)} worth at CoinGecko's price now: ${bag}.` : why,
    });
  }

  const venues = quote.kind === "ok" ? routeVenues(quote.route) : "";
  const route = venues ? ` This quote goes through ${venues}.` : "";
  items.push({
    lead: "Selling it now.",
    body:
      quote.kind === "ok"
        ? `We ask Jupiter what ${bag} sells for in USDC, a digital dollar. Jupiter looks across Solana's exchanges for the best price.${route} Nothing is bought or sold.`
        : quote.kind === "cant_sell"
          ? `We asked Jupiter to sell ${bag} for USDC, a digital dollar. It found no way to do it.`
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

/** The ticket's back (spec 3.1 "Behind"): how the number was made, on a slip, one row per fact. */
function BackRows({ answer, day }: { answer: Answer; day: string }) {
  const { ticker, amount, friday, quote, pool } = answer;
  const rows: [string, string][] = [];
  if (friday.ok) {
    rows.push([`${day}, 1:00 PM PT`, `${usd(friday.priceUiShare)} a share`]);
    rows.push(["You had", `${shares(friday.shares)} ${ticker}`]);
  } else if (answer.sharesNow !== null) {
    rows.push([`${day}, 1:00 PM PT`, "No trade"]);
    rows.push(["Asked about", `${shares(answer.sharesNow)} ${ticker}`]);
  }
  if (quote.kind === "ok" || quote.kind === "cant_sell") rows.push(["Quoted", shortDayTime(quote.quotedAt)]);
  const venues = quote.kind === "ok" ? routeVenues(quote.route) : "";
  if (venues) rows.push(["Sold through", venues]);
  if (pool.which !== "missing" && pool.info.reserveUsd !== null) rows.push([pool.which === "route" ? "Market on route" : "Biggest market", usdCompact(pool.info.reserveUsd)]);
  return (
    <>
      <p className="t-slip-b">{ticker}, {usdAmount(amount)} on {day}</p>
      <div className="rows">
        {rows.map(([k, v]) => (
          <p className="row" key={k}><span>{k}</span><span>{v}</span></p>
        ))}
      </div>
    </>
  );
}

/** What the box shows for an amount: "1,000,000", "12.50". */
const amountText = (amount: number) => usdAmount(amount).slice(1);

export function AnswerView({ initial, site, fridayDate, headline, notice = null }: { initial: Answer; site: string; fridayDate: string | null; headline: string; notice?: string | null }) {
  const day = refDay(fridayDate);
  const [answer, setAnswer] = useState(initial);
  const [text, setText] = useState(amountText(initial.amount));
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [reachError, setReachError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [slow, setSlow] = useState(false);

  // M11: past 600 ms of waiting, the figure's place shows the press loop.
  useEffect(() => {
    if (!pending) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 600);
    return () => clearTimeout(t);
  }, [pending]);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  const { ticker, amount, friday, quote } = answer;

  /** typed: what was in the box when it was submitted; once the answer lands it is reformatted, unless edited since. */
  async function load(next: number, typed?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setInputError(null);
    try {
      const params = new URLSearchParams({ ticker, amount: String(next) });
      const res = await fetch(`/api/answer?${params}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) {
        setInputError(typeof body?.error === "string" ? body.error : "Something went wrong. Try again.");
        return;
      }
      setAnswer(body as Answer);
      if (typed !== undefined) setText((current) => (current === typed ? amountText((body as Answer).amount) : current));
      setReachError(false);
      setEditing(false);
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

  const clock = now === null ? null : now;
  const quoted = quote.kind === "ok" || quote.kind === "cant_sell";
  const stale = clock !== null && quoted && isStale(quote.quotedAt, clock);
  const reload = () => load(amount);
  const keep = amount !== 100 ? `?amount=${amount}` : "";
  const canShare = !stale && !pending && !reachError && friday.ok && quote.kind === "ok" && shareAmount(amount) === amount;
  const canKeep = !stale && !pending && !reachError && !!answer.keepTicket;

  return (
    <main className="page answer-page">

      <div className="answer-block">
      <MarketHead className="t-head head" initial={headline} />
      {notice && <p className="t-small amount-note" role="status">{notice}</p>}

      <div className={`deal-wrap${pending ? " is-pending" : ""}`}>
        {stale && quoted && <Stale time={dayTime(quote.quotedAt)} onRefresh={reload} pending={pending} />}
        <Flip
          className="deal-flip is-natural"
          faceClassName="ticket deal"
          frontLabel="Flip for how we got this number"
          backLabel="Flip back to the price"
          front={
            <div className="deal-face">
              <div className="main answer" aria-live="polite" aria-busy={pending}>
                <p className="stake">
                <span className="stake-amt">{usdAmount(amount)} of</span>
                <label className="chip-pick" aria-label={`Stock: ${ticker}. Change`}>
                  <span aria-hidden="true">{ticker}</span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                  <select {...pointerFocus} value={ticker} onChange={(e) => { window.location.href = `/${e.target.value}${keep}`; }}>
                    {TICKERS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                </p>
                {reachError ? <NoQuote onRetry={reload} pending={pending} /> : slow ? <Press /> : <Result answer={answer} reload={reload} pending={pending} onTry={(n) => { setText(amountText(n)); load(n); }} />}
              </div>
              <hr className="perf cut" />
              <form className="stub" onSubmit={onSubmit} noValidate>
                <p className="t-small stub-lbl">{friday.ok ? `Worth at the ${day} price` : `${day}, no trade`}</p>
                {editing ? (
                  <div className={`stub-field${inputError ? " field-error" : ""}`}>
                    <span aria-hidden="true">$</span>
                    <input
                      id="amount"
                      name="amount"
                      aria-label={`Amount worth at the ${day} price`}
                      inputMode="numeric"
                      enterKeyHint="go"
                      autoComplete="off"
                      autoFocus
                      maxLength={12}
                      value={text}
                      onChange={(e) => setText(e.target.value.replace(/[^\d,.]/g, ""))}
                      onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n); }}
                      aria-invalid={inputError ? true : undefined}
                      aria-describedby={inputError ? "amount-error" : undefined}
                    />
                    <button type="submit" className="btn small" aria-disabled={pending || undefined}>{CTA}</button>
                  </div>
                ) : (
                  <button type="button" className="t-mid stub-amount" aria-label={`Amount worth at the ${day} price: ${usdAmount(amount)}. Change`} onClick={() => setEditing(true)}>
                    {usdAmount(amount)}
                  </button>
                )}
                {!editing && friday.ok && quote.kind === "ok" && <p className="t-small stub-gap">{gapWords(quote.outUsdc - amount)}</p>}
                {inputError && <p id="amount-error" className="t-small risk" role="alert">{inputError}</p>}
              </form>
            </div>
          }
          back={
            <div className="deal-face deal-back">
              <div className="main slip-side t-slip">
                <BackRows answer={answer} day={day} />
                {(canShare || canKeep) && (
                  <p className="actions">
                    {friday.ok && quote.kind === "ok" && !stale && !pending && !reachError && shareAmount(amount) === amount && (
                      <ShareLink className="btn small" site={site} ticker={ticker} amount={amount} quotedAt={quote.quotedAt} fridayDate={fridayDate} sig={answer.share} />
                    )}
                    {canKeep && <a className="link" href={answer.keepTicket!}>Keep till Monday</a>}
                  </p>
                )}
              </div>
              <hr className="perf cut" />
              <div className="stub">
                {friday.ok && quote.kind === "ok" ? (
                  <>
                    <p className="t-small">{deltaLine(quote.outUsdc - amount, day)}</p>
                    <p className="t-mid">{usd(quote.outUsdc)}</p>
                  </>
                ) : (
                  <>
                    <p className="t-small">{day}</p>
                    <p className="t-mid">{usdAmount(amount)}</p>
                  </>
                )}
              </div>
            </div>
          }
        />
      </div>
      </div>

      <details className="fine-print t-slip" id="fine">
        <summary><h2 id="fine-title">How we got this number</h2></summary>
        {friday.ok && quote.kind === "ok" && <p>{deltaLine(quote.outUsdc - amount, day)}.</p>}
        <Fine answer={answer} offline={reachError} day={day} />
        <How answer={answer} day={day} />
      </details>

      <Credit />
    </main>
  );
}
