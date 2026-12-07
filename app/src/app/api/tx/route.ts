// Decodes a transaction the Action built, for the page's "Not sent" panel. It only reads; it never signs or sends.
import { type NextRequest, NextResponse } from "next/server";
import { describeTransaction } from "@/lib/tx.ts";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let tx: unknown;
  try {
    tx = ((await req.json()) as { transaction?: unknown }).transaction;
  } catch {
    tx = undefined;
  }
  if (typeof tx !== "string" || tx.length === 0 || tx.length > 4000) return NextResponse.json({ message: "Send the transaction as base64." }, { status: 400 });
  try {
    return NextResponse.json(await describeTransaction(tx), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ message: `This isn't a transaction we can read: ${err instanceof Error ? err.message : String(err)}` }, { status: 422 });
  }
}
