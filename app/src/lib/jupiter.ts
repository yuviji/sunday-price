// Jupiter sell quote, same call as capture.py jupiter_quote: /swap/v1/quote, USDC out, slippageBps 50.
// Quotes only: nothing is built or signed.
import { JUP_HOSTS, SLIPPAGE_BPS, USDC_DECIMALS, USDC_MINT } from "./constants.ts";
import { cached, dig, getJson, type HttpResult, num } from "./http.ts";

export type Quote = {
  kind: "ok";
  outUsdc: number;
  outUsdcRaw: string;
  inAmountRaw: string;
  /** Jupiter priceImpactPct × 100. How far this sale moves the price; never a fee. */
  priceImpactPct: number | null;
  /** inputMint: what the hop sells. A multi-hop route has legs that sell an intermediate token, such as SOL. */
  route: { label: string; ammKey: string; inputMint: string; percent: number | null }[];
  contextSlot: number | null;
  quotedAt: string;
  host: string;
};

/** The sell itself failed: Jupiter has no route for this amount, or refuses the token. */
export type CantSell = { kind: "cant_sell"; reason: string; code: string | null; quotedAt: string };

/** Jupiter did not answer usefully (timeout, 429, 5xx, bad body). Not a statement about the token. */
export type QuoteUnavailable = { kind: "unavailable"; detail: string; quotedAt: string };

export type QuoteOutcome = Quote | CantSell | QuoteUnavailable;

const NO_ROUTE_CODES = new Set(["NO_ROUTES_FOUND", "COULD_NOT_FIND_ANY_ROUTE", "ROUTE_NOT_FOUND"]);
const NOT_TRADABLE_CODES = new Set(["TOKEN_NOT_TRADABLE", "NOT_TRADABLE"]);

export function quoteUrl(host: string, mint: string, rawIn: bigint): string {
  const params = new URLSearchParams({ inputMint: mint, outputMint: USDC_MINT, amount: rawIn.toString(), slippageBps: String(SLIPPAGE_BPS) });
  return `${host}/swap/v1/quote?${params}`;
}

/**
 * One host's reply. `null` means "ask the next host" (an outage), as capture.py does for anything
 * that is not a 200 with outAmount or a 400.
 */
export function classifyReply(reply: HttpResult, host: string, symbol: string): QuoteOutcome | null {
  const body = reply.json;
  if (reply.status === 200 && body && typeof body === "object") {
    const outRaw = dig(body, "outAmount");
    if (typeof outRaw === "string" && /^\d+$/.test(outRaw)) {
      if (BigInt(outRaw) === 0n) {
        return { kind: "cant_sell", code: "ZERO_OUT", reason: `Jupiter says this much ${symbol} would sell for $0.`, quotedAt: reply.at };
      }
      const impact = num(dig(body, "priceImpactPct"));
      const plan = (dig(body, "routePlan") as unknown[] | undefined) ?? [];
      return {
        kind: "ok",
        outUsdc: Number(outRaw) / 10 ** USDC_DECIMALS,
        outUsdcRaw: outRaw,
        inAmountRaw: String(dig(body, "inAmount") ?? ""),
        priceImpactPct: impact === null ? null : impact * 100,
        route: plan.map((hop) => ({
          label: String(dig(hop, "swapInfo", "label") ?? "unknown"),
          ammKey: String(dig(hop, "swapInfo", "ammKey") ?? ""),
          inputMint: String(dig(hop, "swapInfo", "inputMint") ?? ""),
          percent: num(dig(hop, "percent")),
        })),
        contextSlot: num(dig(body, "contextSlot")),
        quotedAt: reply.at,
        host,
      };
    }
    return null;
  }
  if (reply.status === 400) {
    const code = typeof dig(body, "errorCode") === "string" ? (dig(body, "errorCode") as string) : null;
    const message = String(dig(body, "error") ?? reply.text ?? "");
    if ((code && NO_ROUTE_CODES.has(code)) || /no routes? found|could not find any route|route not found/i.test(message)) {
      return { kind: "cant_sell", code: code ?? "NO_ROUTES_FOUND", reason: `Jupiter found no way to sell this much ${symbol} right now.`, quotedAt: reply.at };
    }
    if ((code && NOT_TRADABLE_CODES.has(code)) || /not tradable|cannot be traded/i.test(message)) {
      return { kind: "cant_sell", code: code ?? "TOKEN_NOT_TRADABLE", reason: `Jupiter says ${symbol} can't be traded right now.`, quotedAt: reply.at };
    }
    return { kind: "unavailable", detail: `${host}: HTTP 400 ${code ?? ""} ${message}`.trim(), quotedAt: reply.at };
  }
  return null;
}

function outageDetail(host: string, reply: HttpResult): string {
  return `${host}: ${reply.error ?? `HTTP ${reply.status}`}${reply.status ? ` ${reply.text.slice(0, 160)}` : ""}`;
}

export type Fetcher = (url: string) => Promise<HttpResult>;

export async function sellQuote(mint: string, rawIn: bigint, symbol: string, fetcher: Fetcher = (u) => getJson(u)): Promise<QuoteOutcome> {
  const details: string[] = [];
  let last: HttpResult | null = null;
  for (const host of JUP_HOSTS) {
    const reply = await fetcher(quoteUrl(host, mint, rawIn));
    last = reply;
    const outcome = classifyReply(reply, host, symbol);
    if (outcome) return outcome;
    details.push(outageDetail(host, reply));
  }
  return { kind: "unavailable", detail: details.join("; "), quotedAt: last?.at ?? new Date().toISOString() };
}

export function cachedSellQuote(mint: string, rawIn: bigint, symbol: string): Promise<QuoteOutcome> {
  return cached(`jup:${mint}:${rawIn}`, () => sellQuote(mint, rawIn, symbol), (q) => q.kind !== "unavailable");
}
