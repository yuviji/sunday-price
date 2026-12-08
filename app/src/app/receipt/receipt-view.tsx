import { figureEm } from "@/lib/figure.ts";
import { type Para, pageModel, type Receipt, type Row } from "@/lib/receipt.ts";
import { Icon } from "../glyph.tsx";
import { CopyLink } from "./copy-link.tsx";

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
          <p className="figure">{row.figure}</p>
        </div>
      </div>
      {row.note && <p className="rc-note">{row.note}</p>}
    </section>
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
      <section className="fine-print" aria-labelledby="rc-fine">
        <h2 id="rc-fine">{m.fineTitle}</h2>
        <div className="fine">
          {m.fine.map((p, i) => (
            <ParaView key={i} p={p} />
          ))}
        </div>
      </section>
      {credits}
    </main>
  );
}
