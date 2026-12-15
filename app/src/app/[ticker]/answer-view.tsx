"use client";

import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Answer } from "@/lib/answer.ts";
import { deepestPoolLine, nextStep, noFridayLine } from "@/lib/copy.ts";
import { CHIP_CLOSED, CTA } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { checkedLine, dayTime, ptTime, quotedLine, routeVenues, shortDayTime, usdAmount, usdCompact } from "@/lib/format.ts";
import { money, price } from "../../ui/fmt.ts";
import { Button } from "../../ui/Button.tsx";
import { usePushed } from "../../ui/Pushed.tsx";
import { PickerScreen } from "../picker.tsx";
import type { Ticker } from "@/lib/constants.ts";
import { gapLines } from "@/lib/gap.ts";
import { checkAmount } from "@/lib/request.ts";
import { isStale } from "@/lib/stale.ts";
import { shareAmount } from "@/lib/share.ts";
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
      <Button variant="secondary" onClick={onRefresh} disabled={pending}>Refresh</Button>
    </div>
  );
}

function NoQuote({ onRetry, pending }: { onRetry: () => void; pending: boolean }) {
  return (
    <div className="state-in">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="print state-art" src="/art/error-inkwell@2x.webp" width={120} height={120} alt="" aria-hidden="true" />
      <p className="t-stub">The wire&rsquo;s down.</p>
      <Button variant="secondary" onClick={onRetry} disabled={pending}>Try again</Button>
    </div>
  );
}

/** The ticket's main side: the figure, no buyer, or the wire being down. */
function Result({ answer, reload, pending, onTry }: { answer: Answer; reload: () => void; pending: boolean; onTry: (amount: number) => void }) {
  const { quote, amount } = answer;
  switch (quote.kind) {
    case "ok": {
      const figure = money(quote.outUsdc);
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
            <Button variant="secondary" onClick={() => onTry(smaller)} disabled={pending}>Try {usdAmount(smaller)}</Button>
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
  const whole = Math.round(diff);
  if (whole === 0) return `Same as ${day}`;
  return `You're ${whole < 0 ? "down" : "up"} ${money(Math.abs(whole))}`;
}

/** The stub's gap in plain words, from the rounded figure so the two add up: "$13 less", "$2 more". */
function gapWords(diff: number): string {
  const whole = Math.round(diff);
  if (whole === 0) return "No change";
  return `${money(Math.abs(whole))} ${whole < 0 ? "less" : "more"}`;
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

/** The ticket's back (spec 3.1 "Behind"): how the number was made, on a slip, one row per fact. */
function BackRows({ answer, day }: { answer: Answer; day: string }) {
  const { ticker, amount, friday, quote, pool } = answer;
  const rows: [string, string][] = [];
  if (friday.ok) {
    rows.push([`${day}, 1:00 PM PT`, `${price(friday.priceUiShare)} a share`]);
  } else if (answer.sharesNow !== null) {
    rows.push([`${day}, 1:00 PM PT`, "No trade"]);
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

/** What the box shows for an amount: "1,000,000". */
const amountText = (amount: number) => Math.round(amount).toLocaleString("en-US");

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
  const picker = usePushed("picker");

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

  if (picker.open) {
    return (
      <PickerScreen
        current={ticker as Ticker}
        onBack={picker.back}
        onPick={(t) => { if (t === ticker) picker.back(); else window.location.replace(`/${t}${keep}`); }}
      />
    );
  }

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
                <button type="button" className="chip-pick" data-picker-trigger="" aria-label={`Stock: ${ticker}. Change`} onClick={picker.push}>
                  <span aria-hidden="true">{ticker}</span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                </button>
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
                      onChange={(e) => setText(e.target.value.replace(/[^\d,]/g, ""))}
                      onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n); }}
                      aria-invalid={inputError ? true : undefined}
                      aria-describedby={inputError ? "amount-error" : undefined}
                    />
                    <Button type="submit" variant="secondary" disabled={pending}>{CTA}</Button>
                  </div>
                ) : (
                  <button type="button" className="t-mid stub-amount" aria-label={`Amount worth at the ${day} price: ${usdAmount(amount)}. Change`} onClick={() => setEditing(true)}>
                    {usdAmount(amount)}
                  </button>
                )}
                {!editing && friday.ok && quote.kind === "ok" && <p className="t-small stub-gap">{gapWords(Math.round(quote.outUsdc) - amount)}</p>}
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
                    {canKeep && <a className="ui-btn ui-secondary" href={answer.keepTicket!}>Keep till Monday</a>}
                  </p>
                )}
              </div>
              <hr className="perf cut" />
              <div className="stub">
                {friday.ok && quote.kind === "ok" ? (
                  <>
                    <p className="t-small">{deltaLine(Math.round(quote.outUsdc) - amount, day)}</p>
                    <p className="t-mid">{money(quote.outUsdc)}</p>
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

      <details className="fine-print t-slip" id="fine" data-prose="">
        <summary><h2 id="fine-title">How we got this number</h2></summary>
        {friday.ok && quote.kind === "ok" && <p>{deltaLine(Math.round(quote.outUsdc) - amount, day)}.</p>}
        <Fine answer={answer} offline={reachError} day={day} />
      </details>

      <Credit />
    </main>
  );
}
