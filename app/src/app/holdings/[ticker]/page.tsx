// Decide (scope B flow 3): one holding, what selling pays now, and one button whose label is the swap's
// on-chain minimum. Keeping is the default: nothing happens unless the button is pressed.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cachedMarkets } from "@/lib/coingecko.ts";
import { isTicker, SAMPLE_WALLET, TICKERS } from "@/lib/constants.ts";
import { getHoldings } from "@/lib/holdings.ts";
import { holdingsHref, parseSource } from "@/lib/source.ts";
import { DecideView } from "./decide-view.tsx";

export const metadata: Metadata = { title: "Sell or keep" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ ticker: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function DecidePage({ params, searchParams }: Props) {
  const { ticker: raw } = await params;
  const q = await searchParams;
  const parsed = parseSource(one(q.wallet));
  if (!isTicker(raw)) {
    const match = TICKERS.find((t) => t.toLowerCase() === raw.toLowerCase());
    if (match) redirect(holdingsHref(parsed.ok ? parsed.source : { kind: "sample" }, match));
    notFound();
  }
  if (!parsed.ok) redirect(`/holdings?wallet=${encodeURIComponent(parsed.typed)}`);
  const source = parsed.source;
  const [result, markets] = await Promise.all([getHoldings(source, raw), cachedMarkets()]);
  const image = markets.ok ? (markets.coins[raw]?.image ?? null) : null;
  const holding = result.ok ? (result.holdings[0] ?? null) : null;
  const signer = source.kind === "wallet" ? source.address : SAMPLE_WALLET;
  const none = source.kind === "wallet" ? `This wallet holds no ${raw}.` : `The sample doesn't hold ${raw}.`;

  return (
    <DecideView
      ticker={raw}
      source={source}
      signer={signer}
      image={image}
      holding={holding}
      problem={result.ok ? (holding ? null : { kind: "none", text: none }) : { kind: "error", text: result.reason }}
    />
  );
}
