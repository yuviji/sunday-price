import { NextResponse } from "next/server";
import { ACTION_HEADERS, ACTIONS_JSON } from "@/lib/actions.ts";

export function GET() {
  return NextResponse.json(ACTIONS_JSON, { headers: ACTION_HEADERS });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}
