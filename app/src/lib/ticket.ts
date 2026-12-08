// The Monday ticket: a link our server signed that says what was quoted and what the holder chose. Everything the
// receipt shows (name, tokens, the Friday amount, the quote in cents, its time, the choice and a sale's transaction)
// sits under one HMAC, so an edited link opens as "This ticket was changed". Tickets never expire. Only the server
// that quoted the figure mints one (answer.ts for /[ticker], holdings.ts for the decide page, receipt-sample.ts for
// the committed example); no route reads a figure from a request and signs it. Server only.
if (typeof window !== "undefined") throw new Error("ticket.ts is server only");
import { isTicker, type Ticker } from "./constants.ts";
import { signFields, verifyFields } from "./sign.ts";

const PURPOSE = "receipt-ticket";

export const CHOICES = ["keep", "not-sent", "sold"] as const;
export type Choice = (typeof CHOICES)[number];

export type Ticket = {
  ticker: Ticker;
  /** The exact tokens being valued, in base units, as a decimal string. */
  raw: string;
  /** Friday's dollar amount, only when the ticket came from the Friday-amount page. Whole cents. */
  fridayCents: number | null;
  /** The quote's figure in whole cents. */
  quoteCents: number;
  /** The quote's time, unix seconds. */
  at: number;
  choice: Choice;
  /** A sale's transaction signature; present exactly when choice is sold. */
  txSig: string | null;
  /** True when the tokens came from the sample basket on the holdings page, not a wallet. Under the signature, so a link cannot claim to be someone's own. */
  sampleBasket?: boolean;
};

const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

/** The sample flag joins the signed fields only when set, so a ticket without it signs exactly as before. */
const fields = (t: Ticket) => [t.ticker, t.raw, t.fridayCents ?? "", t.quoteCents, t.at, t.choice, t.txSig ?? "", ...(t.sampleBasket ? ["sample-basket"] : [])] as const;

/** A well-formed ticket body: the same checks the link's reader applies, so nothing odd is ever signed. */
export function ticketIsSane(t: Ticket): boolean {
  return (
    isTicker(t.ticker) &&
    /^[1-9]\d{0,19}$/.test(t.raw) &&
    (t.fridayCents === null || (Number.isSafeInteger(t.fridayCents) && t.fridayCents > 0)) &&
    Number.isSafeInteger(t.quoteCents) &&
    t.quoteCents > 0 &&
    Number.isSafeInteger(t.at) &&
    t.at > 0 &&
    (CHOICES as readonly string[]).includes(t.choice) &&
    (t.choice === "sold" ? t.txSig !== null && SIG.test(t.txSig) : t.txSig === null)
  );
}

/** The signature for a ticket this server built from its own quote, or null (no secret, or not sane). */
export function signTicket(t: Ticket): string | null {
  return ticketIsSane(t) ? signFields(PURPOSE, fields(t)) : null;
}

export const verifyTicket = (t: Ticket, sig: string | null | undefined): boolean => ticketIsSane(t) && verifyFields(PURPOSE, fields(t), sig);

/** `/receipt?t=NVDAx&r=717497083&a=100000&q=100575&at=1796592274&c=keep&s=…` (`a` only with a Friday amount, `x` only for a sale). */
export function ticketPath(t: Ticket, sig: string): string {
  const q = new URLSearchParams({ t: t.ticker, r: t.raw });
  if (t.fridayCents !== null) q.set("a", String(t.fridayCents));
  q.set("q", String(t.quoteCents));
  q.set("at", String(t.at));
  q.set("c", t.choice);
  if (t.txSig) q.set("x", t.txSig);
  if (t.sampleBasket) q.set("w", "sample");
  q.set("s", sig);
  return `/receipt?${q}`;
}

/** Sign and build the link in one step: null when this deployment has no secret or the ticket is not sane. */
export function mintTicket(t: Ticket): string | null {
  const sig = signTicket(t);
  return sig ? ticketPath(t, sig) : null;
}

type Q = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** A link's fields as a ticket, or null when they are missing or not shaped like one. Says nothing about the signature. */
export function readTicket(q: Q): Ticket | null {
  const num = (v: string | undefined) => (v !== undefined && /^[1-9]\d{0,14}$/.test(v) ? Number(v) : null);
  const ticker = one(q.t);
  const raw = one(q.r);
  const quoteCents = num(one(q.q));
  const at = num(one(q.at));
  const choice = one(q.c);
  const a = one(q.a);
  const w = one(q.w);
  const fridayCents = a === undefined ? null : num(a);
  if (!ticker || !isTicker(ticker) || !raw || quoteCents === null || at === null || !choice || (a !== undefined && fridayCents === null)) return null;
  if (!(CHOICES as readonly string[]).includes(choice)) return null;
  if (w !== undefined && w !== "sample") return null;
  const t: Ticket = { ticker, raw, fridayCents, quoteCents, at, choice: choice as Choice, txSig: one(q.x) ?? null, ...(w === "sample" ? { sampleBasket: true } : {}) };
  return ticketIsSane(t) ? t : null;
}
