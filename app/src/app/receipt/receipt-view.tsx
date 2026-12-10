import { figureEm } from "@/lib/figure.ts";
import { type Para, pageModel, type Receipt, type Row } from "@/lib/receipt.ts";
import { Icon } from "../glyph.tsx";
import { CopyLink } from "./copy-link.tsx";
import { Rise } from "../rise.tsx";

function RowView({ row }: { row: Row }) {
  if (row.figure === null) {
    return (
      <section className="rc-row">
        {!row.inline && <p className="rc-label">{row.label}</p>}
        <p className="rc-none">
          {row.icon && <Icon kind={row.icon} />}
          <span>{row.inline ? `${row.label} ${row.note}` : row.note}</span>
        </p>
        {row.retry && (
          <a className="rc-retry" href="">
            Try again
          </a>
        )}
      </section>
    );
  }
  return (
    <section className="rc-row">
      <p className="rc-label">{row.label}</p>
      <div className="answer">
        <div className="figure-box" style={{ "--em": figureEm(row.figure) } as React.CSSProperties}>
          <p className="figure">
            <Rise text={row.figure} />
          </p>
        </div>
      </div>
      {row.note && <p className="rc-note">{row.note}</p>}
    </section>
  );
}

const dollars = (f: string | null) => (f === null ? null : Number(f.replace(/[^0-9.]/g, "")));

/** The difference between the two rows, pressed on like a stamp. Only when both rows have a figure. */
function Stamp({ selling, keeping }: { selling: Row; keeping: Row }) {
  const a = dollars(selling.figure);
  const b = dollars(keeping.figure);
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const d = Math.round((a - b) * 100) / 100;
  if (d === 0) return null;
  const word = d > 0 ? "Selling" : "Keeping";
  const amount = Math.abs(d).toLocaleString("en-US", { style: "currency", currency: "USD" });
  return (
    <p className="rc-stamp" aria-label={`${word} came out ${amount} ahead`}>
      <span className="rc-stamp-word">{word}</span>
      <span className="rc-stamp-fig">+{amount}</span>
    </p>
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
  const credits = (
    <div className="credit">
      {m.credits.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
  if (m.kind === "lone") {
    return (
      <main className="page rc">
        <div className="verdict verdict-error rc-lone">
          <p className="verdict-word">
            <Icon kind="offline" />
            {m.word}
          </p>
          <p className="verdict-reason">{m.reason}</p>
        </div>
        {m.onward && (
          <a className="more" href={m.onward.href}>
            {m.onward.text}
          </a>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="art" src="/art/closed-exchange.webp" width={960} height={720} alt="" aria-hidden="true" decoding="async" />
        {credits}
      </main>
    );
  }
  return (
    <main className="page rc">
      {testNote && <p className="test-tag">TEST STATE · {testNote}</p>}
      <h1 className="rc-title">
        <span className="rc-name">{m.name}</span>
        <span className="rc-what">{m.title}</span>
      </h1>
      <RowView row={m.selling} />
      <RowView row={m.keeping} />
      <Stamp selling={m.selling} keeping={m.keeping} />
      {m.keepLink && (
        <div className="rc-keep">
          <p>{m.keepLink.line}</p>
          <div className="links">
            <CopyLink />
            <a className="more" href={m.keepLink.back.href}>
              {m.keepLink.back.text}
            </a>
          </div>
        </div>
      )}
      {m.onward && (
        <a className="more" href={m.onward.href}>
          {m.onward.text}
        </a>
      )}
      <details className="fine-print">
        <summary><h2 id="rc-fine">{m.fineTitle}</h2></summary>
        <div className="fine">
          {m.fine.map((p, i) => (
            <ParaView key={i} p={p} />
          ))}
        </div>
      </details>
      {credits}
    </main>
  );
}
