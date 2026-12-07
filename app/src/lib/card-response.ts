// The card route's whole job, with the drawing injectable so tests can run it offline. The card draws a figure only
// from a link our server signed (share-sign.ts) and dated within FRESH_AT_S; it never asks Jupiter for one. Every
// other link gets the figure-free card.
import { type CardInput, CACHE_NONE, genericSpec, signedSpec } from "./card.ts";
import { renderCardPng } from "./card-image.ts";
import { TICKERS, isTicker } from "./constants.ts";
import { checkAmount } from "./request.ts";
import { FRESH_AT_S, freshAt } from "./share.ts";
import { verifyShare } from "./share-sign.ts";

export type CardDeps = { render: typeof renderCardPng };

const real: CardDeps = { render: renderCardPng };

const json = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": CACHE_NONE } });

/** The card with no figure: static, so cached for a day, and it never asks Jupiter for anything. */
async function drawGeneric(ticker: CardInput["ticker"] | null, deps: CardDeps): Promise<Response> {
  const spec = genericSpec(ticker);
  try {
    const png = await deps.render(spec);
    return new Response(Buffer.from(png), { headers: { "Content-Type": "image/png", "Cache-Control": spec.cacheControl } });
  } catch (err) {
    console.error(`[card] generic ${ticker ?? "site"}: could not draw: ${err instanceof Error ? err.message : String(err)}`);
    return json(500, "Couldn't draw the card.");
  }
}

/** Same checks as the page and /api/answer: six names (other cases go to the right one), an amount in bounds. */
export async function cardResponse(params: URLSearchParams, deps: CardDeps = real, nowMs: number = Date.now()): Promise<Response> {
  const raw = params.get("ticker") ?? "";
  const wantsGeneric = params.get("generic") === "1";
  if (wantsGeneric && !raw) return drawGeneric(null, deps);
  if (!isTicker(raw)) {
    const match = TICKERS.find((t) => t.toLowerCase() === raw.toLowerCase());
    if (!match) return json(404, "Unknown name.");
    const next = new URLSearchParams(params);
    next.set("ticker", match);
    return new Response(null, { status: 308, headers: { Location: `/api/card?${next}`, "Cache-Control": CACHE_NONE } });
  }
  // A figure only for a link we signed, with a share time no more than 10 minutes old. Everything else: no figure.
  const at = freshAt(params.get("at"), nowMs);
  const checked = checkAmount(params.get("amount"));
  const cents = !wantsGeneric && at !== null && checked.ok ? verifyShare(raw, checked.amount, params.get("f"), at, params.get("s")) : null;
  if (at === null || cents === null || !checked.ok) return drawGeneric(raw, deps);
  const spec = signedSpec(raw, checked.amount, cents, FRESH_AT_S - (nowMs / 1000 - at));
  try {
    const png = await deps.render(spec);
    return new Response(Buffer.from(png), { headers: { "Content-Type": "image/png", "Cache-Control": spec.cacheControl } });
  } catch (err) {
    console.error(`[card] ${raw}: could not draw: ${err instanceof Error ? err.message : String(err)}`);
    return json(500, "Couldn't draw the card.");
  }
}
