// The Monday receipt, worked out when a ticket link is opened: no storage, no schedule. A signed ticket is
// graded from GeckoTerminal's 6:30 AM PT Monday candle and, for a sale that was signed, the transaction on-chain.
// It is hindsight at the ticket's size, never a verdict on which choice was better, and never a proof: the HMAC
// shows only that the link is ours. Server only (it verifies signatures).
import { CREDIT_TEXT, GT_CREDIT, JUPITER_CREDIT, NOT_FOR_US, type Ticker } from "./constants.ts";
import { stamp, usd, usdAmount } from "./format.ts";
import { gradingPoint, mondayOutcome, mondayPool, type MondayOutcome, valueUsd } from "./monday.ts";
import { NO_MONDAY_TRADE } from "./replay.ts";
import { SAMPLE } from "./holdings.ts";
import { readSaleTx, type SaleRead, usdcDollars } from "./sale-tx.ts";
import { type Ticket, verifyTicket } from "./ticket.ts";

/** Keeps a clock time and its zone on one line: "6:30 AM PT" never breaks across lines. */
export const glue = (s: string): string => s.replace(/(\d{1,2}:\d{2}) (AM|PM)( PT)?/g, (_m, t, ap, pt) => `${t}\u00a0${ap}${pt ? "\u00a0PT" : ""}`);

export const SAMPLE_TITLE = "Your weekend, settled.";
export const MONDAY_ROW_LABEL = glue("Mon 6:30 AM PT, on-chain price");
export const NOT_SENT_LINE = "Not sent: graded from the Sunday quote, no sale happened";
export const CHANGED = "This link was changed.";
export const NO_PRICE = "No price right now";
export const NO_TXN_DATA = "No transaction data right now";
/** Past the Monday minute but GeckoTerminal has not shown the candle yet: ask again before saying there was no trade. */
export const SETTLING_S = 300;

export type Row = {
  label: string;
  /** Dollars as the page shows them, or null when there is no figure. */
  figure: string | null;
  /** Said under the figure, or in its place when there is none. */
  note: string | null;
  retry?: boolean;
  /** A row with no figure reads on one line: "Keeping: Opens Mon Dec 7, 6:30 AM PT". */
  inline?: boolean;
  /** Why there is no figure: waiting for Monday, or it is not available. */
  icon?: "clock" | "offline";
};

export type Receipt =
  | { state: "none" }
  | { state: "changed" }
  | { state: "pending"; ticket: Ticket; title: string; selling: Row; keeping: Row; opens: string; sample: boolean }
  | { state: "graded"; ticket: Ticket; title: string; selling: Row; keeping: Row; sample: boolean };

export type Deps = {
  monday: (ticker: Ticker, point: number, nowS: number) => Promise<MondayOutcome>;
  sale: (signature: string, ticker: Ticker, raw: bigint, at: number) => Promise<SaleRead>;
};
export const LIVE: Deps = { monday: (t, p, n) => mondayOutcome(t, p, n), sale: (s, t, raw, at) => readSaleTx(s, t, { raw, notBefore: at }) };

const cents = (c: number) => usd(c / 100);

/** The ticket's own time, as the receipt dates the quote. */
export const quoteStamp = (t: Ticket) => glue(stamp(t.at * 1000));
/** "Sun 1:24 PM PT": the slip's short time. */
const shortStamp = (ms: number) => stamp(ms).replace(/ [A-Z][a-z]{2} \d{1,2},/, "");

function sellingRow(t: Ticket, sale: SaleRead | null): Row {
  if (t.choice === "sold") {
    const label = "The sale paid";
    switch (sale?.kind) {
      case "paid":
        return { label, figure: usd(usdcDollars(sale.usdcRaw)), note: "USDC received, read from the transaction on Solana" };
      case "missing":
        return { label, figure: null, note: "We couldn't find this transaction on Solana", icon: "offline" };
      case "failed_onchain":
        return { label, figure: null, note: "This transaction failed on Solana", icon: "offline" };
      case "not_a_sale":
        return { label, figure: null, note: `This transaction doesn't show ${t.ticker} paid out in USDC`, icon: "offline" };
      default:
        return { label, figure: null, note: NO_TXN_DATA, retry: true, icon: "offline" };
    }
  }
  const label = glue(`${shortStamp(t.at * 1000)} quote`);
  return { label, figure: cents(t.quoteCents), note: t.choice === "not-sent" ? NOT_SENT_LINE : `Jupiter quoted this at ${quoteStamp(t)}. It is not a sale.` };
}

export function titleFor(t: Ticket, sample: boolean): string {
  if (sample) return SAMPLE_TITLE;
  if (t.sampleBasket) {
    const shares = SAMPLE.find((s) => s.ticker === t.ticker)?.shares;
    return `${shares ? `${shares} ` : ""}${t.ticker}, quoted ${quoteStamp(t)}`;
  }
  return `${t.fridayCents !== null ? `Friday ${usdAmount(t.fridayCents / 100)} of ${t.ticker}` : `Your ${t.ticker}`}, quoted ${quoteStamp(t)}`;
}


/** Open a link. `sample` says whether the ticket is the committed example (the page labels it as a replay). */
export async function openReceipt(ticket: Ticket | null, sig: string | null | undefined, nowS: number, sample: boolean, deps: Deps = LIVE): Promise<Receipt> {
  if (!ticket || !verifyTicket(ticket, sig)) return { state: "changed" };
  const point = gradingPoint(ticket.at);
  const opens = glue(shortStamp(point * 1000));
  const pendingKeeping: Row = { label: "Keeping:", figure: null, note: `Opens ${opens}`, inline: true, icon: "clock" };
  const pending = (keeping: Row = pendingKeeping): Receipt => ({ state: "pending", ticket, title: titleFor(ticket, sample), selling: sellingRow(ticket, null), keeping, opens, sample });
  if (nowS < point) return pending();

  const [monday, sale] = await Promise.all([deps.monday(ticket.ticker, point, nowS), ticket.choice === "sold" && ticket.txSig ? deps.sale(ticket.txSig, ticket.ticker, BigInt(ticket.raw), ticket.at) : Promise.resolve(null)]);
  if ((monday.kind === "no_trade" || monday.kind === "not_yet") && nowS < point + SETTLING_S) return pending({ label: "Keeping:", figure: null, note: glue("Monday 6:30 AM PT just passed. Check again in a minute."), inline: true, icon: "clock", retry: true });

  let keeping: Row;
  if (monday.kind === "ok") {
    keeping = { label: glue("Mon 6:30 AM PT"), figure: usd(valueUsd(BigInt(ticket.raw), monday.point.usdPerRawToken)), note: MONDAY_ROW_LABEL };
  } else if (monday.kind === "no_trade") {
    keeping = { label: "Keeping:", figure: null, note: glue(NO_MONDAY_TRADE), inline: true, icon: "offline" };
  } else {
    keeping = { label: "Keeping:", figure: null, note: NO_PRICE, inline: true, icon: "offline", retry: true };
  }
  return {
    state: "graded",
    ticket,
    title: titleFor(ticket, sample),
    selling: sellingRow(ticket, sale),
    keeping,
    sample,
  };
}

export const FINE_RULE = glue(
  "Keeping is your tokens times the on-chain price at 6:30 AM PT Monday: the 6:30 one-minute candle on the deepest USDC pool. It is a price, not what a sale would pay, and not the stock's open. If nothing traded in that minute we show no figure.",
);
export const HINDSIGHT = "Hindsight at your size. The signature shows the link came from us.";

/** One fine-print paragraph: text around an optional link. */
export type Para = { before?: string; link?: { text: string; href: string }; after?: string };

/** Everything a receipt page says, as plain data, so tests read the exact words the page shows. */
export type PageModel =
  | { kind: "lone"; word: string; reason: string; onward: Onward | null; credits: string[] }
  | { kind: "ticket"; name: string; title: string; friday: string | null; selling: Row; keeping: Row; keepLink: KeepLink | null; onward: Onward | null; fineTitle: string; fine: Para[]; credits: string[] };

/** The one quiet way out of a page that would otherwise end. */
export type Onward = { text: string; href: string };

/** On a ticket still waiting for Monday: the line that says the link is the receipt, and the way back to the stock's page. */
export type KeepLink = { line: string; back: { text: string; href: string } };

export const keepLine = () => `Save this link. It becomes your receipt.`;

export function pageModel(r: Receipt): PageModel {
  if (r.state === "none" || r.state === "changed") {
    const changed = r.state === "changed";
    return {
      kind: "lone",
      word: changed ? CHANGED : "No receipt here.",
      reason: changed ? "No receipt for this link. Open the ticket from the page that gave it to you." : "A receipt opens from a ticket link on a stock's page.",
      onward: changed ? { text: "Check a price", href: "/NVDAx" } : { text: "Last Monday's receipt", href: "/receipt/latest" },
      credits: [CREDIT_TEXT, GT_CREDIT, NOT_FOR_US],
    };
  }
  const { ticket } = r;
  const pool = mondayPool(ticket.ticker);
  const sold = ticket.choice === "sold";
  const fine: Para[] = [{ before: FINE_RULE }];
  if (sold && ticket.txSig) {
    fine.push({ before: "The sale paid is your USDC balance change in ", link: { text: "this transaction", href: `https://explorer.solana.com/tx/${ticket.txSig}` }, after: ", read from Solana when you open this page." });
  }
  if (pool) fine.push({ link: { text: `The ${ticket.ticker} pool`, href: `https://www.geckoterminal.com/solana/pools/${pool}` }, after: `. Prices come from its one-minute trades on GeckoTerminal.` });
  fine.push({ before: HINDSIGHT });
  return {
    kind: "ticket",
    name: ticket.ticker,
    title: r.title,
    friday: ticket.fridayCents !== null ? usd(ticket.fridayCents / 100) : null,
    selling: r.selling,
    keeping: r.keeping,
    keepLink: r.state === "pending" ? { line: keepLine(), back: { text: `Back to ${ticket.ticker}`, href: `/${ticket.ticker}` } } : null,
    onward: r.state === "graded" ? { text: "Check another stock", href: "/stocks" } : null,
    fineTitle: `How this ${r.state === "graded" ? "receipt" : "ticket"} works`,
    fine,
    credits: [CREDIT_TEXT, GT_CREDIT, ...(sold ? [] : [JUPITER_CREDIT]), NOT_FOR_US],
  };
}

/** All the words on the page, in order. */
export function pageText(r: Receipt): string {
  const m = pageModel(r);
  const row = (x: Row) => [x.label, x.figure, x.note, x.retry ? "Try again" : null];
  if (m.kind === "lone") return [m.word, m.reason, m.onward?.text, ...m.credits].join("\n");
  const fine = m.fine.map((p) => [p.before, p.link?.text, p.after].filter(Boolean).join(""));
  return [m.name, m.title, ...row(m.selling), ...row(m.keeping), m.keepLink?.line, m.keepLink?.back.text, m.onward?.text, m.fineTitle, ...fine, ...m.credits].filter((x) => x).join("\n");
}
