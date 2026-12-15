// Decide (scope B flow 3): one holding, what selling pays now, and one button whose label is the swap's
// on-chain minimum. Keeping is the default: nothing happens unless the button is pressed.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cachedMarkets } from "@/lib/coingecko.ts";
import { isTicker, TICKERS } from "@/lib/constants.ts";
import { fridayDateLabel } from "@/lib/friday.ts";
import { getHoldings, holdingTickets } from "@/lib/holdings.ts";
import { shareAmount } from "@/lib/share.ts";
import { genericMetadata, shareMetadata } from "@/lib/share-meta.ts";
import { siteUrl } from "@/lib/site.ts";
import { holdingsHref, parseSource } from "@/lib/source.ts";
import { DecideView } from "./decide-view.tsx";

const TITLE = "Sell or keep";
const titleFor = (t: string) => `Sell or keep your ${t}`;
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ ticker: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The card for this holding's Friday value, so the page shares as that name at that amount. Without a Friday value there is no card. */
export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { ticker } = await params;
  const q = await searchParams;
  const parsed = parseSource(one(q.wallet));
  if (!isTicker(ticker)) return { title: TITLE };
  if (!parsed.ok || !parsed.source) return { ...genericMetadata(ticker), title: titleFor(ticker), description: `The exact sale your wallet would sign for your ${ticker}. Nothing is sent.` };
  const result = await getHoldings(parsed.source, ticker);
  const holding = result.ok ? (result.holdings[0] ?? null) : null;
  const amount = holding?.friday.ok ? shareAmount(holding.friday.usd) : null;
  return { ...(amount === null ? genericMetadata(ticker) : shareMetadata(ticker, amount, one(q.at), one(q.f), one(q.s))), title: titleFor(ticker), description: `The exact sale your wallet would sign for your ${ticker}. Nothing is sent.` };
}

export default async function DecidePage({ params, searchParams }: Props) {
  const { ticker: raw } = await params;
  const q = await searchParams;
  const parsed = parseSource(one(q.wallet));
  if (!isTicker(raw)) {
    const match = TICKERS.find((t) => t.toLowerCase() === raw.toLowerCase());
    if (match) redirect(holdingsHref(parsed.ok ? parsed.source : null, match));
    notFound();
  }
  if (!parsed.ok) redirect(`/holdings?wallet=${encodeURIComponent(parsed.typed)}`);
  // No wallet pasted: nothing to sell yet, so go back to the one action (paste an address).
  if (!parsed.source) redirect("/holdings");
  const source = parsed.source;
  const [result, markets] = await Promise.all([getHoldings(source, raw), cachedMarkets()]);
  const image = markets.ok ? (markets.coins[raw]?.image ?? null) : null;
  const holding = result.ok ? (result.holdings[0] ?? null) : null;
  const signer = source.address;
  const none = `This wallet holds no ${raw}.`;

  return (
    <DecideView
      site={siteUrl()}
      fridayDate={fridayDateLabel()}
      ticker={raw}
      source={source}
      signer={signer}
      image={image}
      holding={holding}
      tickets={holding ? holdingTickets(holding) : null}
      problem={result.ok ? (holding ? null : { kind: "none", text: none }) : { kind: "error", text: result.reason }}
    />
  );
}
