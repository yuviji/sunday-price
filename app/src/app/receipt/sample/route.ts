// The judge's sample receipt: a signed ticket minted here from committed data (never from the request), then a redirect to it.
import { samplePath } from "@/lib/receipt-sample.ts";

export const dynamic = "force-dynamic";

export function GET() {
  const path = samplePath();
  if (!path) return new Response("The sample receipt needs this deployment's signing secret.", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(null, { status: 307, headers: { Location: path, "Cache-Control": "no-store" } });
}
