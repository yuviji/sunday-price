// The card route's whole job, with its two collaborators injectable so tests can run it offline. The route passes the
// real ones: the page's own sizeAndQuote (live Jupiter) and the next/og drawing.
import { type Fixture, parseFixture, sizeAndQuote } from "./answer.ts";
import { type CardInput, CACHE_NONE, cardSpec, genericSpec } from "./card.ts";
import { renderCardPng } from "./card-image.ts";
import { TICKERS, isTicker } from "./constants.ts";
import { fridayRef } from "./friday.ts";
import { checkAmount } from "./request.ts";
import { freshAt } from "./share.ts";

export type CardDeps = {
  size: (ticker: CardInput["ticker"], amount: number, fixture: Fixture | null) => ReturnType<typeof sizeAndQuote>;
  render: typeof renderCardPng;
};

const real: CardDeps = { size: sizeAndQuote, render: renderCardPng };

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
  // A live figure only for a share we dated: a valid `at` no more than 30 minutes old. Every other link gets no figure.
  if (wantsGeneric || freshAt(params.get("at"), nowMs) === null) return drawGeneric(raw, deps);
  const checked = checkAmount(params.get("amount"));
  if (!checked.ok) return json(400, checked.message);
  const fixture = parseFixture(params.get("state"));

  const base = { ticker: raw, amount: checked.amount, test: fixture };
  let spec;
  try {
    const sized = await deps.size(raw, checked.amount, fixture);
    spec = cardSpec({ ...base, fridayOk: sized.friday.ok, quote: sized.quote });
  } catch (err) {
    // A card with no figure, never one cached: whatever broke is not the market's answer.
    console.warn(`[card] ${raw}: ${err instanceof Error ? err.message : String(err)}`);
    const quote = { kind: "unavailable" as const, detail: "card could not size the sale", quotedAt: new Date().toISOString() };
    spec = cardSpec({ ...base, fridayOk: fridayRef(raw).ok, quote });
  }
  try {
    const png = await deps.render(spec);
    // A test state is never cached either.
    return new Response(Buffer.from(png), { headers: { "Content-Type": "image/png", "Cache-Control": fixture ? CACHE_NONE : spec.cacheControl } });
  } catch (err) {
    console.error(`[card] ${raw}: could not draw: ${err instanceof Error ? err.message : String(err)}`);
    return json(500, "Couldn't draw the card.");
  }
}
