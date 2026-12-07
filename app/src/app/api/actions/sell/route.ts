import { type NextRequest, NextResponse } from "next/server";
import { ACTION_HEADERS, actionGet, parseSellParams, postSell } from "@/lib/actions.ts";
import { TOKENS } from "@/lib/constants.ts";
import { cachedSellQuote } from "@/lib/jupiter.ts";

export const dynamic = "force-dynamic";

const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: ACTION_HEADERS });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(req: NextRequest) {
  const parsed = parseSellParams(req.nextUrl.searchParams);
  if (!parsed.ok) return reply({ message: parsed.message }, 400);
  const p = parsed.params;
  // With a fixed amount the button can carry the live minimum; for "all my tokens" the balance is unknown until POST.
  const quote = p.raw === null ? null : await cachedSellQuote(TOKENS[p.ticker].mint, p.raw, p.ticker);
  const min = quote?.kind === "ok" ? quote.minOutUsdcRaw : null;
  return reply(actionGet(p, new URL("/icon.png", req.nextUrl.origin).toString(), min));
}

export async function POST(req: NextRequest) {
  const parsed = parseSellParams(req.nextUrl.searchParams);
  if (!parsed.ok) return reply({ message: parsed.message }, 400);
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply({ message: "Send JSON with your wallet address as account." }, 400);
  }
  const result = await postSell(parsed.params, body);
  return reply(result.body, result.status);
}
