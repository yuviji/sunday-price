"use client";

import Link from "next/link";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { CREDIT, GT_CREDIT, TICKERS, type Ticker } from "@/lib/constants.ts";
import { figureEm } from "@/lib/figure.ts";
import { usdAmount } from "@/lib/format.ts";
import { Rise } from "../rise.tsx";
import { openFold } from "../fold.ts";
import {
  checkLines,
  checkReplayAmount,
  findWeekend,
  markLine,
  NOT_FOR_US,
  pctText,
  REPLAY_DEFAULT_AMOUNT,
  REPLAY_FILE,
  REPLAY_LABEL,
  replay,
  replayHref,
  replayWeekends,
  settledAmountText,
  shortLabel,
  SOURCE_LINE,
  staleSundayLine,
  STOCK_NAMES,
  stripBars,
  stripMonths,
  stripReadout,
  stripScale,
  stripValueText,
  type ReplayPoint,
  type ReplayPointView,
  type ReplayView as View,
  type StripBar,
  weekendLong,
  weekendName,
  weekendStory,
} from "@/lib/replay.ts";

const PRESETS = [100, 1000, 10000] as const;

type Props = { ticker: Ticker; friday: string; amountText: string; notice: string | null; receiptSample: boolean };

function Chevron({ dir }: { dir: "left" | "right" | "down" }) {
  const d = { left: "M15 5l-7 7 7 7", right: "M9 5l7 7-7 7", down: "M5 9l7 7 7-7" }[dir];
  return (
    <svg className="chev" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** The strip: one bar per weekend, Friday to Monday 6:30 AM PT. A slider: drag, tap, or arrow keys; a mouse previews on hover. */
function Strip({ bars, index, onPick, label }: { bars: StripBar[]; index: number; onPick: (i: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const scale = useMemo(() => stripScale(bars), [bars]);
  const top = scale.up / (scale.up + scale.down);
  const at = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return null;
    return Math.min(bars.length - 1, Math.max(0, Math.floor(((clientX - r.left) / r.width) * bars.length)));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setHover(null);
    const i = at(e.clientX);
    if (i !== null) onPick(i);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const i = at(e.clientX);
    if (i === null) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) onPick(i);
    else if (e.pointerType === "mouse") setHover(i);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = bars.length - 1;
    const to = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, PageDown: index - 4, PageUp: index + 4, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onPick(Math.min(last, Math.max(0, to)));
  };
  const height = (b: StripBar) => (b.pct === null ? 0 : b.pct >= 0 ? b.pct / scale.up : -b.pct / scale.down);
  // The readout sits in its own band above the plot; the chosen one is flush with its bar, the hover preview slides.
  const tip = (i: number, text: string, quiet: boolean) => (
    <span className={`readout${quiet ? " is-preview" : i > (bars.length - 1) / 2 ? " is-end" : ""}`} style={{ "--i": i } as CSSProperties}>
      {text}
    </span>
  );
  const sel = bars[index];
  const preview = hover !== null && hover !== index ? hover : null;

  return (
    <div className="strip-wrap">
      <div
        ref={ref}
        className="strip"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={bars.length}
        aria-valuenow={index + 1}
        aria-valuetext={stripValueText(sel)}
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        onKeyDown={key}
        style={{ "--n": bars.length, "--i": index, "--top": top } as CSSProperties}
      >
        <span className="axis" aria-hidden="true" />
        <span className="cols" aria-hidden="true">
          {bars.map((b, i) => (
            <span key={b.friday} className={`col${i === index ? " is-sel" : ""}${i === preview ? " is-hover" : ""}`}>
              {b.kind === "move" ? (
                <span className={`bar ${(b.pct ?? 0) >= 0 ? "up" : "down"}`} style={{ "--h": height(b), "--b": i } as CSSProperties} />
              ) : (
                <span className="ring" />
              )}
            </span>
          ))}
          <span className={`knob${sel.kind !== "move" ? " is-gap" : Math.round((sel.pct ?? 0) * 10) < 0 ? " is-down" : ""}`} />
          {preview === null ? tip(index, stripReadout(sel), false) : tip(preview, `${bars[preview].name} · ${stripReadout(bars[preview])}`, true)}
        </span>
      </div>
      <div className="months" aria-hidden="true" style={{ "--n": bars.length } as CSSProperties}>
        {stripMonths(bars).map(({ i, month }) => (
          <span key={month} style={{ "--i": i } as CSSProperties}>
            {month}
          </span>
        ))}
      </div>
    </div>
  );
}

function Figure({ text }: { text: string }) {
  return (
    <div className="figure-box replay-figure" style={{ "--em": figureEm(text) } as CSSProperties}>
      <p className="figure" key={text}>
        <Rise text={text} />
      </p>
    </div>
  );
}

function Missing({ word, reason }: { word: string; reason: string }) {
  return (
    <div className="missing">
      <p className="missing-word">
        <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M8 12h8" />
        </svg>
        {word}
      </p>
      <p className="missing-reason">{reason}</p>
    </div>
  );
}

/** Friday, Sunday, then Monday 6:30 AM PT as the big number. A missing price is said, never filled. */
function Points({ view, ticker, amountError }: { view: View; ticker: Ticker; amountError: string | null }) {
  const w = view.weekend;
  const [fri, sun, mon] = view.points;
  if (amountError) {
    return (
      <p className="amount-problem" id="amount-error" role="alert">
        {amountError}
      </p>
    );
  }
  if (view.status === "no_friday") {
    return (
      <Missing
        word={REPLAY_FILE.unavailable}
        reason={`${ticker} had no on-chain trade between 12:55 and 1:00 PM PT that Friday, so there is no Friday price to start from. We don't fill one in.`}
      />
    );
  }
  return (
    <ol className="points">
      <li className="then">
        {shortLabel("friday", w.fridayPoint)}: {fri.dollarsText}
      </li>
      <li className="then">
        {shortLabel("sunday", w.sundayPoint)}: {sun.dollarsText}
      </li>
      <li className="mon">
        <p className="now">{w.mondayPoint ? shortLabel("monday", w.mondayPoint) : "Monday"}:</p>
        {mon.dollarsText ? (
          <Figure text={mon.dollarsText} />
        ) : (
          <Missing word={mon.note ?? ""} reason={`Nobody traded ${ticker} on-chain in that minute. We don't fill one in.`} />
        )}
      </li>
    </ol>
  );
}

function PointDetail({ p, point }: { p: ReplayPointView; point: ReplayPoint | null }) {
  return (
    <li>
      <p className="d-label">{p.label}</p>
      <p className="d-value">
        {p.dollarsText ?? p.note}
        {p.pctVsFridayText && <span className="d-pct"> · {p.pctVsFridayText} from Friday</span>}
      </p>
      {point && (
        <p>
          {p.tradedLine} · GeckoTerminal
          {point.stale && `. The last trade before 1:00 PM PT, ${point.minutesBeforeAnchor} minutes early.`}
        </p>
      )}
      {point && checkLines(point).map((l) => <p key={l}>{l}</p>)}
    </li>
  );
}

export function ReplayView(props: Props) {
  const first = checkReplayAmount(props.amountText);
  const [ticker, setTicker] = useState<Ticker>(props.ticker);
  const [friday, setFriday] = useState(props.friday);
  const [text, setText] = useState(first.ok ? first.amount.toLocaleString("en-US") : props.amountText);
  const [notice, setNotice] = useState(props.notice);

  const check = checkReplayAmount(text);
  const amount = check.ok ? check.amount : null;
  const amountError = check.ok ? null : check.message;

  const weekends = replayWeekends(ticker);
  const weekend = findWeekend(ticker, friday) ?? weekends[weekends.length - 1];
  const index = weekends.indexOf(weekend);
  const view = replay(weekend, ticker, amount ?? 1);
  const bars = useMemo(() => stripBars(ticker), [ticker]);
  const story = weekendStory(ticker, weekend.friday);
  const mark = markLine(weekend);
  const staleNote = weekend.fridayPoint ? staleSundayLine(weekend) : null;
  const name = STOCK_NAMES[ticker];

  // The URL follows the view, so a copied link reproduces it. A bad amount stays in the URL as typed.
  const urlAmount = amount ?? text;
  useEffect(() => {
    const href = replayHref(ticker, weekend.friday, urlAmount);
    if (window.location.pathname + window.location.search !== href) window.history.replaceState(window.history.state, "", href);
  }, [ticker, weekend.friday, urlAmount]);

  // One short announcement after the view settles, instead of one per weekend while dragging.
  const [spoken, setSpoken] = useState("");
  const summary =
    amount === null
      ? ""
      : view.status === "no_friday"
        ? `${name}, ${weekendLong(weekend)}: ${REPLAY_FILE.unavailable}.`
        : `${name}, ${weekendLong(weekend)}. Friday ${view.points[0].dollarsText}. ${shortLabel("sunday", weekend.sundayPoint)} ${view.points[1].dollarsText}. Monday 6:30 AM PT ${view.points[2].dollarsText ?? view.points[2].note}.`;
  useEffect(() => {
    const t = setTimeout(() => setSpoken(summary), 600);
    return () => clearTimeout(t);
  }, [summary]);

  const pick = (i: number) => {
    setNotice(null);
    // A detent under the thumb for each weekend crossed, where the phone supports it.
    if (weekends[i].friday !== weekend.friday && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(8);
    setFriday(weekends[i].friday);
  };
  const step = (d: number) => pick(Math.min(weekends.length - 1, Math.max(0, index + d)));

  return (
    <main className="page replay">
      <div className="replay-hero">
        <div className="head">
          <p className="replay-tag">{REPLAY_LABEL}</p>
          {notice && (
            <p className="replay-notice" role="status">
              {notice} Showing {name}, {weekendName(weekend)}.
            </p>
          )}

          <h1 className="sr-only">
            What {amount === null ? "your amount" : usdAmount(amount)} of {name} ({ticker}) at Friday&apos;s price was worth, {weekendLong(weekend)}
          </h1>

          <div className="stock">
            <span className="stock-face" aria-hidden="true">
              <span className="stock-name">{name}</span>
              <span className="stock-ticker">{ticker}</span>
              <Chevron dir="down" />
            </span>
            <select
              aria-label="Stock"
              value={ticker}
              onChange={(e) => {
                setNotice(null);
                setTicker(e.target.value as Ticker);
              }}
            >
              {TICKERS.map((t) => (
                <option key={t} value={t}>
                  {STOCK_NAMES[t]} ({t})
                </option>
              ))}
            </select>
          </div>
        </div>

        <section className="result" aria-label="At your amount">
          <Points view={view} ticker={ticker} amountError={amountError} />
        </section>

        {/* On a phone these flow around the result (CSS order); on a wide screen they stack beside it, the date and ‹ › right above the strip. */}
        <div className="control">
          <div className="when-block">
            <div className="weekend-row">
              <p className="weekend">{weekendLong(weekend)}</p>
              <div className="steps">
                <button type="button" onClick={() => step(-1)} aria-disabled={index === 0 || undefined} aria-label="Earlier weekend">
                  <Chevron dir="left" />
                </button>
                <button type="button" onClick={() => step(1)} aria-disabled={index === weekends.length - 1 || undefined} aria-label="Later weekend">
                  <Chevron dir="right" />
                </button>
              </div>
            </div>
            {(story || weekend.market || staleNote || mark) && (
              <div className="notes">
                {story && <p className="story">{story}</p>}
                {weekend.market && <p>{weekend.market.note}</p>}
                {staleNote && <p>{staleNote}</p>}
                {mark && (
                  <p>
                    {mark} <a href="#where" onClick={() => openFold("where")}>See the checks</a>
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="picker">
            <Strip bars={bars} index={index} onPick={pick} label={`Weekend, ${name}`} />

            <div className="amount">
              <div className={`amount-field${amountError ? " field-error" : ""}`}>
                <span aria-hidden="true">$</span>
                <input
                  id="replay-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  enterKeyHint="done"
                  placeholder={REPLAY_DEFAULT_AMOUNT.toLocaleString("en-US")}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onBlur={() => setText(settledAmountText(text))}
                  aria-invalid={amountError ? true : undefined}
                  aria-describedby={amountError ? "amount-error" : undefined}
                />
                <label htmlFor="replay-amount">
                  <span className="sr-only">Amount </span>on Friday
                </label>
              </div>
              <div className="presets" role="group" aria-label="Quick amounts">
                {PRESETS.map((p) => (
                  <button key={p} type="button" aria-pressed={amount === p} onClick={() => setText(p.toLocaleString("en-US"))}>
                    {usdAmount(p)}
                  </button>
                ))}
              </div>
            </div>

            <p className="live-step">
              Holding {ticker}?{" "}
              <Link href={amount === null ? `/${ticker}` : `/${ticker}?amount=${amount}`} prefetch={false}>
                See what selling pays
              </Link>
            </p>
            {props.receiptSample && (
              <p className="live-step">
                <a href="/receipt/latest">Last Monday&apos;s receipt</a>
              </p>
            )}
            <p className="live-step">
              <a href="/record">Sunday or Monday: {weekends.length} weekends</a>
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="art" src="/art/closed-exchange.webp" width={960} height={720} alt="" aria-hidden="true" decoding="async" />
          </div>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {spoken}
      </p>

      <details className="fine-print replay-fine" id="where">
        <summary><h2 id="where-title">Where these numbers come from</h2></summary>
        <div className="fine">
          <p>
            Your Friday amount, scaled by the token&apos;s on-chain price at each time. These are prices, not a sale. We have no record of how much
            these pools could take back then, so the replay never says what selling would have paid.
          </p>
          <p>On a normal week, US regular trading ends Friday at <span className="nowrap">1:00 PM PT</span> and opens again Monday at <span className="nowrap">6:30 AM PT</span>.</p>
          <ul className="d-points">
            {view.points.map((p, i) => (
              <PointDetail key={p.slot} p={amountError ? { ...p, dollarsText: null } : p} point={[weekend.fridayPoint, weekend.sundayPoint, weekend.mondayPoint][i]} />
            ))}
          </ul>
          {weekend.multiplierStepPct !== null && (
            <p>
              This weekend xStocks changed how much stock each token stands for, by {weekend.multiplierStepPct.toFixed(2)}%. The replay scales by
              the token&apos;s price, so its figures include that change. That is also why they are whole dollars.
            </p>
          )}
          <p>{SOURCE_LINE}</p>
        </div>

        <details className="all">
          <summary>All {weekends.length} weekends for {ticker}</summary>
          <table>
            <caption className="sr-only">
              {name} ({ticker}) at {amount === null ? "your amount" : usdAmount(amount)} on Friday, every weekend in the replay
            </caption>
            <thead>
              <tr>
                <th scope="col">Weekend</th>
                <th scope="col">Sunday</th>
                <th scope="col">Monday 6:30 AM PT</th>
              </tr>
            </thead>
            <tbody>
              {weekends.map((w, i) => {
                const v = replay(w, ticker, amount ?? 1);
                const cell = (p: ReplayPointView) => (amount === null ? "" : (p.dollarsText ?? p.note));
                return (
                  <tr key={w.friday} aria-current={i === index ? "true" : undefined}>
                    <th scope="row">
                      <a
                        href={replayHref(ticker, w.friday, urlAmount)}
                        onClick={(e) => {
                          e.preventDefault();
                          pick(i);
                          window.scrollTo({ top: 0 });
                        }}
                      >
                        {weekendName(w)}
                      </a>
                      {w.market && <span className="t-note"> {w.market.kind === "closed" ? "holiday" : "half day"}</span>}
                    </th>
                    {v.status === "no_friday" ? (
                      <td colSpan={2}>{REPLAY_FILE.unavailable}</td>
                    ) : (
                      <>
                        <td>{cell(v.points[1])}</td>
                        <td>{cell(v.points[2])}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      </details>

      <div className="credit">
        <p>{CREDIT}</p>
        <p>{GT_CREDIT}</p>
        <p>{NOT_FOR_US}</p>
      </div>
    </main>
  );
}
