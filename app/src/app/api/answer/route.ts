import { type NextRequest, NextResponse } from "next/server";
import { getAnswer, parseFixture } from "@/lib/answer.ts";
import { isTicker } from "@/lib/constants.ts";
import { checkAmount } from "@/lib/request.ts";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const ticker = q.get("ticker") ?? "";
  if (!isTicker(ticker)) return NextResponse.json({ error: "Unknown name." }, { status: 404 });
  const amount = checkAmount(q.get("amount"));
  if (!amount.ok) return NextResponse.json({ error: amount.message }, { status: 400 });
  const answer = await getAnswer(ticker, amount.amount, parseFixture(q.get("state")));
  return NextResponse.json(answer, { headers: { "Cache-Control": "no-store" } });
}
