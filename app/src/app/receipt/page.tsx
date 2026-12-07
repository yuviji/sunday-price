// The Monday receipt (scope B flow 5). The link is a signed ticket; what it shows is worked out now, from GeckoTerminal
// and (for a sale) the chain. Nothing is stored.
import type { Metadata } from "next";
import { openReceipt } from "@/lib/receipt.ts";
import { isSample } from "@/lib/receipt-sample.ts";
import { readTicket } from "@/lib/ticket.ts";
import { ReceiptView } from "./receipt-view.tsx";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Monday receipt", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ReceiptPage({ searchParams }: Props) {
  const q = await searchParams;
  const ticket = readTicket(q);
  const receipt = Object.keys(q).length === 0 ? ({ state: "none" } as const) : await openReceipt(ticket, one(q.s), Math.floor(Date.now() / 1000), ticket !== null && isSample(ticket));
  return <ReceiptView receipt={receipt} />;
}
