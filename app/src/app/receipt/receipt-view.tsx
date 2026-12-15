import { figureEm } from "@/lib/figure.ts";
import { type Para, pageModel, type Receipt, type Row } from "@/lib/receipt.ts";
import { Credit } from "../credit.tsx";
import { CopyLink } from "./copy-link.tsx";
import { Flip } from "../flip.tsx";

/** One slip row: label left in brown, value right. A missing figure is said, never filled. */
function SlipRow({ row }: { row: Row }) {
  return (
    <p className="row">
      <span>{row.inline ? row.label.replace(/:$/, "") : row.label}</span>
      <span>{row.figure ?? row.note}</span>
    </p>
  );
}

const dollars = (f: string | null) => (f === null ? null : Number(f.replace(/[^0-9.]/g, "")));

/** The torn stub's figure: how much more one choice paid than the other. Only when both rows have a figure. */
function Difference({ selling, keeping }: { selling: Row; keeping: Row }) {
  const a = dollars(selling.figure);
  const b = dollars(keeping.figure);
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const d = Math.round((a - b) * 100) / 100;
  if (d === 0) return <p className="t-stub">Same either way.</p>;
  const amount = Math.abs(d).toLocaleString("en-US", { style: "currency", currency: "USD" });
  return (
    <div className="rc-diff">
      <div className="figure-box" style={{ "--em": figureEm(amount) } as React.CSSProperties}>
        <p className="figure t-fig">{amount}</p>
      </div>
      <p className="t-stub">{d > 0 ? "more by selling Sunday" : "more by keeping"}</p>
    </div>
  );
}

const ParaView = ({ p }: { p: Para }) => (
  <p>
    {p.before}
    {p.link && <a href={p.link.href}>{p.link.text}</a>}
    {p.after}
  </p>
);

export function ReceiptView({ receipt, testNote = null }: { receipt: Receipt; testNote?: string | null }) {
  const m = pageModel(receipt);
  const credit = <Credit also={["GeckoTerminal", "Jupiter"]} />;
  if (m.kind === "lone") {
    return (
      <main className="page rc rc-lone">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="print lone-art" src="/art/state-not-found-ink@2x.webp" width={160} height={160} alt="" aria-hidden="true" />
        <h1 className="t-head">{m.word}</h1>
        {m.onward && (
          <a className="link" href={m.onward.href}>
            {m.onward.text}
          </a>
        )}
        {credit}
      </main>
    );
  }
  const torn = m.keeping.figure !== null || !m.keepLink;
  return (
    <main className="page rc">
      {testNote && <p className="test-note">Test state: {testNote}</p>}
      <h1 className="t-head head">Your weekend, settled.</h1>
      {torn ? (
        <Flip
          className="rc-flip is-natural"
          faceClassName="rc-face"
          frontLabel="Turn the stub over for both prices"
          backLabel="Turn back to the difference"
          front={
            <div className="slip-stub t-slip is-torn">
              <Difference selling={m.selling} keeping={m.keeping} />
              {m.keeping.retry && (
                <a className="link" href="">
                  Try again
                </a>
              )}
            </div>
          }
          back={
            <div className="slip-top t-slip">
              <p className="t-slip-b">{m.name}</p>
              {m.friday && (
                <p className="row">
                  <span>Fri 1:00 PM PT</span>
                  <span>{m.friday}</span>
                </p>
              )}
              <SlipRow row={m.selling} />
              <SlipRow row={m.keeping} />
            </div>
          }
        />
      ) : (
        <div className="rc-slip">
          <div className="slip-top t-slip">
            <p className="t-slip-b">{m.name}</p>
            {m.friday && (
              <p className="row">
                <span>Fri 1:00 PM PT</span>
                <span>{m.friday}</span>
              </p>
            )}
            <SlipRow row={m.selling} />
          </div>
          <div className="tear-line">
            <span className="t-small">{m.keeping.note}</span>
          </div>
          <div className="slip-stub t-slip">
            <p className="row"><span>Monday</span><span>$???.??</span></p>
            {m.keeping.retry && (
              <a className="link" href="">
                Try again
              </a>
            )}
          </div>
        </div>
      )}
      {m.keepLink && (
        <div className="rc-keep">
          <CopyLink />
          <p className="t-small">{m.keepLink.line}</p>
        </div>
      )}
      {m.onward && (
        <p className="rc-onward">
          <a className="link" href={m.onward.href}>
            {m.onward.text}
          </a>
        </p>
      )}
      <details className="fine-print t-slip">
        <summary><h2 id="rc-fine">{m.fineTitle}</h2></summary>
        <div className="fine">
          {m.selling.note && <p>{m.selling.note}</p>}
          {m.fine.map((p, i) => (
            <ParaView key={i} p={p} />
          ))}
        </div>
      </details>
      {credit}
    </main>
  );
}
