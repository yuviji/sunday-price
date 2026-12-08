// What a sale really paid, read from its transaction on-chain (public RPC getTransaction, jsonParsed): the fee
// payer's USDC balance change, from preTokenBalances and postTokenBalances. Never the quote.
import { TOKENS, type Ticker, USDC_DECIMALS, USDC_MINT } from "./constants.ts";
import { dig } from "./http.ts";
import { rpc, type RpcReply } from "./solana.ts";

export type SaleRead =
  | { kind: "paid"; usdcRaw: bigint }
  /** RPC answered and has no such transaction (yet). */
  | { kind: "missing" }
  | { kind: "failed_onchain" }
  /** The transaction is real but is not a sale of this name for USDC by its signer. */
  | { kind: "not_a_sale" }
  /** The RPC call itself failed. */
  | { kind: "unreachable"; detail: string };

export type RpcFn = (method: string, params: unknown[]) => Promise<RpcReply>;

type Balance = { owner: string; mint: string; amount: bigint };

function balances(list: unknown): Balance[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((b) => {
    const owner = dig(b, "owner");
    const mint = dig(b, "mint");
    const amount = dig(b, "uiTokenAmount", "amount");
    return typeof owner === "string" && typeof mint === "string" && typeof amount === "string" && /^\d+$/.test(amount) ? [{ owner, mint, amount: BigInt(amount) }] : [];
  });
}

const total = (list: Balance[], owner: string, mint: string) => list.filter((b) => b.owner === owner && b.mint === mint).reduce((sum, b) => sum + b.amount, 0n);

/** What the ticket says the sale was: the tokens that left, and the wallet that sold them when the ticket names one. */
export type SaleExpect = { raw: bigint; wallet?: string | null; /** Unix seconds: a transaction confirmed before this cannot be the sale of this quote. */ notBefore?: number };

/** A balance change is the ticket's amount when it is within one base unit of it. */
const ROUNDING = 1n;

/** The fee payer is the first signer. Its USDC rose and its `ticker` balance fell by the ticket's tokens, or this is not that sale. */
export function readSale(result: unknown, ticker: Ticker, expect: SaleExpect): SaleRead {
  if (result === null || result === undefined) return { kind: "missing" };
  if (dig(result, "meta", "err") !== null && dig(result, "meta", "err") !== undefined) return { kind: "failed_onchain" };
  const blockTime = dig(result, "blockTime");
  if (expect.notBefore !== undefined && (typeof blockTime !== "number" || blockTime < expect.notBefore)) return { kind: "not_a_sale" };
  const keys = dig(result, "transaction", "message", "accountKeys");
  const payer = Array.isArray(keys) ? dig(keys[0], "pubkey") : undefined;
  if (typeof payer !== "string" || (expect.wallet && payer !== expect.wallet)) return { kind: "not_a_sale" };
  const pre = balances(dig(result, "meta", "preTokenBalances"));
  const post = balances(dig(result, "meta", "postTokenBalances"));
  const usdc = total(post, payer, USDC_MINT) - total(pre, payer, USDC_MINT);
  const stock = total(post, payer, TOKENS[ticker].mint) - total(pre, payer, TOKENS[ticker].mint);
  const moved = -stock - expect.raw;
  return usdc > 0n && stock < 0n && moved >= -ROUNDING && moved <= ROUNDING ? { kind: "paid", usdcRaw: usdc } : { kind: "not_a_sale" };
}

export async function readSaleTx(signature: string, ticker: Ticker, expect: SaleExpect, call: RpcFn = rpc): Promise<SaleRead> {
  const reply = await call("getTransaction", [signature, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }]);
  if (!reply.ok) return { kind: "unreachable", detail: reply.detail };
  return readSale(reply.result, ticker, expect);
}

/** USDC base units as dollars. */
export const usdcDollars = (raw: bigint): number => Number(raw) / 10 ** USDC_DECIMALS;
