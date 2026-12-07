import type { NextRequest } from "next/server";
import { cardResponse } from "@/lib/card-response.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The share card for one name at one Friday amount: /api/card?ticker=NVDAx&amount=1000. */
export function GET(req: NextRequest) {
  return cardResponse(req.nextUrl.searchParams);
}
