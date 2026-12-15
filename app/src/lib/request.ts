import { DEFAULT_AMOUNT, MAX_AMOUNT, MIN_AMOUNT } from "./constants.ts";
import { parseAmount, usdAmount } from "./format.ts";

export type AmountCheck = { ok: true; amount: number } | { ok: false; message: string };

/** An empty box means the default $1,000. Anything else must be dollars between the limits. */
export function checkAmount(text: string | null | undefined): AmountCheck {
  if (text == null || String(text).trim() === "") return { ok: true, amount: DEFAULT_AMOUNT };
  const amount = parseAmount(text);
  if (amount === null) return { ok: false, message: "Type a dollar amount, like 100 or 250.50." };
  if (amount < MIN_AMOUNT || amount > MAX_AMOUNT) {
    return { ok: false, message: `Pick an amount from ${usdAmount(MIN_AMOUNT)} to ${usdAmount(MAX_AMOUNT)}.` };
  }
  return { ok: true, amount };
}

/** Next's searchParams back as "?amount=1", or "" when there are none. */
export function queryString(q: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(q)) for (const v of [value ?? []].flat()) params.append(key, v);
  const s = params.toString();
  return s ? `?${s}` : "";
}
