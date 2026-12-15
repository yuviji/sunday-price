import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getAnswer } from "@/lib/answer.ts";
import { DEFAULT_AMOUNT, TICKERS, isTicker } from "@/lib/constants.ts";
import { parseAmount, usdAmount } from "@/lib/format.ts";
import { fridayDateLabel } from "@/lib/friday.ts";
import { marketArt, marketHeadline } from "@/lib/market.ts";
import { checkAmount, queryString } from "@/lib/request.ts";
import { shareMetadata } from "@/lib/share-meta.ts";
import { siteUrl } from "@/lib/site.ts";
import { AnswerView } from "./answer-view.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ ticker: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { ticker } = await params;
  if (!isTicker(ticker)) return {};
  const q = await searchParams;
  const checked = checkAmount(one(q.amount));
  return shareMetadata(ticker, checked.ok ? checked.amount : DEFAULT_AMOUNT, one(q.at), one(q.f), one(q.s));
}

/** A bad ?amount= never fails silently: the default ticket shows, with one line saying why. */
function amountNotice(typed: string, message: string): string {
  const shown = typed.length > 12 ? `${typed.slice(0, 12)}\u2026` : typed;
  const showing = `Showing ${usdAmount(DEFAULT_AMOUNT)}.`;
  return parseAmount(typed) === null ? `${showing} \u201c${shown}\u201d isn\u2019t an amount.` : `${showing} ${message}`;
}

export default async function TickerPage({ params, searchParams }: Props) {
  const { ticker: raw } = await params;
  const q = await searchParams;
  if (!isTicker(raw)) {
    const match = TICKERS.find((t) => t.toLowerCase() === raw.toLowerCase());
    if (match) redirect(`/${match}${queryString(q)}`);
    notFound();
  }
  const checked = checkAmount(one(q.amount));
  const amount = checked.ok ? checked.amount : DEFAULT_AMOUNT;
  const answer = await getAnswer(raw, amount);
  const now = Date.now();
  return <AnswerView initial={answer} site={siteUrl()} fridayDate={fridayDateLabel()} headline={marketHeadline(now)} art={marketArt(now)} notice={checked.ok ? null : amountNotice(one(q.amount) ?? "", checked.message)} />;
}
