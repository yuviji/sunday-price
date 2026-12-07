// The weekend replay (scope B flow 1): the landing, no wallet, no live calls. The server reads the URL so a
// shared link renders the same view on first paint; the client view keeps every change instant and the URL in sync.
import type { Metadata } from "next";
import { canSign } from "@/lib/sign.ts";
import { parseReplayQuery } from "@/lib/replay.ts";
import { ReplayView } from "./replay-view.tsx";

export const metadata: Metadata = { title: "Weekend replay" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ReplayPage({ searchParams }: Props) {
  const q = parseReplayQuery(await searchParams);
  return <ReplayView ticker={q.ticker} friday={q.weekend.friday} amountText={q.amountText} notice={q.notice} receiptSample={canSign()} />;
}
