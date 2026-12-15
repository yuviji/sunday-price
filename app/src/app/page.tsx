import type { Metadata } from "next";
import TickerPage, { generateMetadata as tickerMetadata } from "./[ticker]/page.tsx";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const NVDAX = Promise.resolve({ ticker: "NVDAx" });

/** The home ticket opens at $1,000 (spec 3.1); ?amount= still wins. */
const withAmount = (q: Props["searchParams"]) => q.then((p) => (p.amount === undefined ? { ...p, amount: "1000" } : p));

/** "/" is the answer ticket for NVDAx in front of the shut exchange (spec 3.1). */
export function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return tickerMetadata({ params: NVDAX, searchParams: withAmount(searchParams) });
}

export default function Home({ searchParams }: Props) {
  return TickerPage({ params: NVDAX, searchParams: withAmount(searchParams) });
}
