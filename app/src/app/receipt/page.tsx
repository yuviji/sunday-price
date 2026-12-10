// The Monday receipt (scope B flow 5). The link is a signed ticket; what it shows is worked out now, from GeckoTerminal
// and (for a sale) the chain. Nothing is stored.
import type { Metadata } from "next";
import { type Deps, LIVE, openReceipt } from "@/lib/receipt.ts";
import { redirect } from "next/navigation";
import { isSample, samplePath } from "@/lib/receipt-sample.ts";
import { genericMetadata } from "@/lib/share-meta.ts";
import { gradingPoint } from "@/lib/monday.ts";
import { readTicket } from "@/lib/ticket.ts";
import { ReceiptView } from "./receipt-view.tsx";

export const dynamic = "force-dynamic";
const TITLE = "Monday receipt";
const DESCRIPTION = "A saved quote, next to Monday's 6:30 AM PT on-chain price. Open it to see both.";
// No figure in the preview: a receipt link's text and card never carry one.
const generic = genericMetadata();
export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  robots: { index: false, follow: false },
  openGraph: { ...generic.openGraph, title: TITLE, description: DESCRIPTION },
  twitter: { ...generic.twitter, title: TITLE, description: DESCRIPTION },
};

// Dev only (npm run dev), like the answer page's ?state=: a signed ticket opened against a made-up Monday reply, so the
// states that need a missing candle can be seen. Production never reads it.
const TEST_STATES = {
  pending: { note: "The clock is set to before Monday 6:30 AM PT for this test.", shift: true, monday: { kind: "not_yet", pool: "" } },
  "no-trade": { note: "GeckoTerminal's reply replaced by one with a later candle and none at 6:30 for this test.", shift: false, monday: { kind: "no_trade", pool: "" } },
  "no-price": { note: "GeckoTerminal's outage simulated for this test.", shift: false, monday: { kind: "failed", detail: "HTTP 500", pool: "" } },
} as const;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ReceiptPage({ searchParams }: Props) {
  const q = await searchParams;
  // A cold visit opens the latest real weekend's receipt, so the payoff is one tap from anywhere.
  if (Object.keys(q).length === 0) {
    const latest = samplePath();
    if (latest) redirect(latest);
  }
  const ticket = readTicket(q);
  const testKey = process.env.NODE_ENV === "production" ? undefined : one(q.state);
  const test = testKey && Object.hasOwn(TEST_STATES, testKey) ? TEST_STATES[testKey as keyof typeof TEST_STATES] : null;
  const deps: Deps = test ? { ...LIVE, monday: async () => test.monday } : LIVE;
  const now = Math.floor(Date.now() / 1000);
  const at = test?.shift && ticket ? gradingPoint(ticket.at) - 3600 : test ? gradingPoint(ticket?.at ?? now) + 3600 : now;
  const receipt = Object.keys(q).length === 0 ? ({ state: "none" } as const) : await openReceipt(ticket, one(q.s), at, ticket !== null && isSample(ticket), deps);
  return <ReceiptView receipt={receipt} testNote={test?.note ?? null} />;
}
