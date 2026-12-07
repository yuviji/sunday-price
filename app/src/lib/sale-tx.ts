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

/** The fee payer is the first signer. Its USDC rose and its `ticker` balance fell, or this is not that sale. */
export function readSale(result: unknown, ticker: Ticker): SaleRead {
  if (result === null || result === undefined) return { kind: "missing" };
  if (dig(result, "meta", "err") !== null && dig(result, "meta", "err") !== undefined) return { kind: "failed_onchain" };
  const keys = dig(result, "transaction", "message", "accountKeys");
  const payer = Array.isArray(keys) ? dig(keys[0], "pubkey") : undefined;
  if (typeof payer !== "string") return { kind: "not_a_sale" };
  const pre = balances(dig(result, "meta", "preTokenBalances"));
  const post = balances(dig(result, "meta", "postTokenBalances"));
  const usdc = total(post, payer, USDC_MINT) - total(pre, payer, USDC_MINT);
  const stock = total(post, payer, TOKENS[ticker].mint) - total(pre, payer, TOKENS[ticker].mint);
  return usdc > 0n && stock < 0n ? { kind: "paid", usdcRaw: usdc } : { kind: "not_a_sale" };
}

export async function readSaleTx(signature: string, ticker: Ticker, call: RpcFn = rpc): Promise<SaleRead> {
  const reply = await call("getTransaction", [signature, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }]);
  if (!reply.ok) return { kind: "unreachable", detail: reply.detail };
  return readSale(reply.result, ticker);
}

/** USDC base units as dollars. */
export const usdcDollars = (raw: bigint): number => Number(raw) / 10 ** USDC_DECIMALS;
