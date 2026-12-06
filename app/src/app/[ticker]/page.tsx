import { notFound, redirect } from "next/navigation";
import { getAnswer, parseFixture } from "@/lib/answer.ts";
import { DEFAULT_AMOUNT, TICKERS, isTicker } from "@/lib/constants.ts";
import { checkAmount, queryString } from "@/lib/request.ts";
import { AnswerView } from "./answer-view.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ ticker: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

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
  const fixture = parseFixture(one(q.state));
  const answer = await getAnswer(raw, amount, fixture);
  return <AnswerView initial={answer} />;
}
