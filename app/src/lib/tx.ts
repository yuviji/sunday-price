// Reads Jupiter's unsigned sale transaction back out of its bytes, so the page shows what it would do: who
// signs it, which programs it calls, how many tokens go in and the least USDC that can come out.
// decodeTransaction is pure; describeTransaction also asks Solana what the token accounts in it hold.
import { base58Encode } from "./base58.ts";
import { TICKERS, TOKENS, USDC_MINT, type Ticker } from "./constants.ts";
import { dig } from "./http.ts";
import { type RpcReply, rpc, TOKEN_2022 } from "./solana.ts";

export const JUPITER_V6 = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

export const PROGRAM_NAMES: Record<string, string> = {
  [JUPITER_V6]: "Jupiter Aggregator v6",
  [COMPUTE_BUDGET]: "Compute Budget",
  [TOKEN]: "Token Program",
  [TOKEN_2022]: "Token-2022",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "Associated Token Account",
  "11111111111111111111111111111111": "System Program",
};

type Instruction = { programIndex: number; accounts: number[]; data: Uint8Array };
type Lookup = { table: string; writable: number[]; readonly: number[] };

export type DecodedMessage = {
  version: "legacy" | 0;
  signaturesRequired: number;
  /** Every signature slot is 64 zero bytes: nobody has signed it. */
  unsigned: boolean;
  header: { required: number; readonlySigned: number; readonlyUnsigned: number };
  staticKeys: string[];
  blockhash: string;
  instructions: Instruction[];
  lookups: Lookup[];
};

class Reader {
  at = 0;
  readonly buf: Uint8Array;
  constructor(buf: Uint8Array) {
    this.buf = buf;
  }
  byte(): number {
    if (this.at >= this.buf.length) throw new Error("transaction ends early");
    return this.buf[this.at++];
  }
  bytes(n: number): Uint8Array {
    if (this.at + n > this.buf.length) throw new Error("transaction ends early");
    const out = this.buf.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }
  /** Solana's compact-u16 length. */
  short(): number {
    let value = 0;
    for (let shift = 0; shift < 21; shift += 7) {
      const b = this.byte();
      value |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return value;
    }
    throw new Error("bad compact-u16");
  }
}

export function decodeTransaction(base64: string): DecodedMessage {
  const r = new Reader(Uint8Array.from(Buffer.from(base64, "base64")));
  const sigCount = r.short();
  let unsigned = true;
  for (let i = 0; i < sigCount; i++) if (r.bytes(64).some((b) => b !== 0)) unsigned = false;
  let version: DecodedMessage["version"] = "legacy";
  if (r.buf[r.at] & 0x80) {
    const v = r.byte() & 0x7f;
    if (v !== 0) throw new Error(`unsupported transaction version ${v}`);
    version = 0;
  }
  const header = { required: r.byte(), readonlySigned: r.byte(), readonlyUnsigned: r.byte() };
  const staticKeys = Array.from({ length: r.short() }, () => base58Encode(r.bytes(32)));
  const blockhash = base58Encode(r.bytes(32));
  const instructions = Array.from({ length: r.short() }, () => {
    const programIndex = r.byte();
    const accounts = [...r.bytes(r.short())];
    const data = Uint8Array.from(r.bytes(r.short()));
    return { programIndex, accounts, data };
  });
  const lookups: Lookup[] =
    version === 0
      ? Array.from({ length: r.short() }, () => ({ table: base58Encode(r.bytes(32)), writable: [...r.bytes(r.short())], readonly: [...r.bytes(r.short())] }))
      : [];
  if (r.at !== r.buf.length) throw new Error("trailing bytes after the message");
  if (sigCount !== header.required) throw new Error("signature count does not match the header");
  return { version, signaturesRequired: header.required, unsigned, header, staticKeys, blockhash, instructions, lookups };
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const u64 = (b: Uint8Array, at: number) => Buffer.from(b).readBigUInt64LE(at);

/**
 * Jupiter v6's ExactIn route instructions end with in_amount u64, quoted_out_amount u64, slippage_bps u16 and
 * platform_fee_bps u8, after a route plan of variable length, so the tail is read from the end. `accounts` gives
 * the instruction's positions of the user's source and destination token accounts, from Jupiter's IDL.
 */
const ROUTES: Record<string, { name: string; source: number; destination: number }> = {
  e517cb977ae3ad2a: { name: "route", source: 2, destination: 3 },
  c1209b3341d69c81: { name: "shared_accounts_route", source: 3, destination: 6 },
};

export type JupiterSwap = {
  instruction: string;
  inAmountRaw: bigint;
  quotedOutRaw: bigint;
  slippageBps: number;
  platformBps: number;
  /** The least USDC the program accepts: quoted out less slippage, rounded up (matches Jupiter's otherAmountThreshold). */
  minOutRaw: bigint;
  sourceIndex: number;
  destinationIndex: number;
};

export function minOutFor(quotedOutRaw: bigint, slippageBps: number): bigint {
  const n = quotedOutRaw * BigInt(10_000 - slippageBps);
  return (n + 9_999n) / 10_000n;
}

export function readJupiterSwap(ix: Instruction): JupiterSwap | null {
  const route = ROUTES[hex(ix.data.subarray(0, 8))];
  if (!route || ix.data.length < 8 + 19) return null;
  const tail = ix.data.length - 19;
  const quotedOutRaw = u64(ix.data, tail + 8);
  const slippageBps = Buffer.from(ix.data).readUInt16LE(tail + 16);
  return {
    instruction: route.name,
    inAmountRaw: u64(ix.data, tail),
    quotedOutRaw,
    slippageBps,
    platformBps: ix.data[tail + 18],
    minOutRaw: minOutFor(quotedOutRaw, slippageBps),
    sourceIndex: ix.accounts[route.source],
    destinationIndex: ix.accounts[route.destination],
  };
}

export function computeBudget(ix: Instruction): { unitLimit?: number; microLamports?: bigint } {
  if (ix.data[0] === 2 && ix.data.length >= 5) return { unitLimit: Buffer.from(ix.data).readUInt32LE(1) };
  if (ix.data[0] === 3 && ix.data.length >= 9) return { microLamports: u64(ix.data, 1) };
  return {};
}

/** Static keys, then every table's writable entries, then every table's readonly entries: the order instructions index into. */
export function allKeys(msg: DecodedMessage, tables: Map<string, string[]>): (string | null)[] {
  const pick = (l: Lookup, idx: number[]) => idx.map((i) => tables.get(l.table)?.[i] ?? null);
  return [...msg.staticKeys, ...msg.lookups.flatMap((l) => pick(l, l.writable)), ...msg.lookups.flatMap((l) => pick(l, l.readonly))];
}

export type TokenAccount = { address: string; exists: boolean; mint: string | null; owner: string | null; program: string | null; ticker: Ticker | "USDC" | null };

export type Described = {
  signer: string;
  unsigned: boolean;
  signaturesRequired: number;
  programs: { id: string; name: string | null }[];
  computeUnitLimit: number | null;
  swap: (Omit<JupiterSwap, "inAmountRaw" | "quotedOutRaw" | "minOutRaw" | "sourceIndex" | "destinationIndex"> & {
    inAmountRaw: string;
    quotedOutRaw: string;
    minOutRaw: string;
    source: TokenAccount | null;
    destination: TokenAccount | null;
  }) | null;
  lookupTables: string[];
  /** Plain sentence when a part could not be read from Solana; the bytes above still decoded. */
  note: string | null;
};

const MINT_NAMES = new Map<string, Ticker | "USDC">([...TICKERS.map((t) => [TOKENS[t].mint, t] as const), [USDC_MINT, "USDC"]]);

export type RpcCall = (method: string, params: unknown[]) => Promise<RpcReply>;

function tokenAccount(address: string, value: unknown): TokenAccount {
  const info = dig(value, "data", "parsed", "info");
  const mint = typeof dig(info, "mint") === "string" ? (dig(info, "mint") as string) : null;
  return {
    address,
    exists: value != null,
    mint,
    owner: typeof dig(info, "owner") === "string" ? (dig(info, "owner") as string) : null,
    program: typeof dig(value, "owner") === "string" ? (dig(value, "owner") as string) : null,
    ticker: mint ? (MINT_NAMES.get(mint) ?? null) : null,
  };
}

export async function describeTransaction(base64: string, call: RpcCall = rpc): Promise<Described> {
  const msg = decodeTransaction(base64);
  const notes: string[] = [];

  const tables = new Map<string, string[]>();
  if (msg.lookups.length) {
    const reply = await call("getMultipleAccounts", [msg.lookups.map((l) => l.table), { encoding: "jsonParsed" }]);
    const values = reply.ok ? dig(reply.result, "value") : null;
    msg.lookups.forEach((l, i) => {
      const addresses = Array.isArray(values) ? dig(values[i], "data", "parsed", "info", "addresses") : null;
      if (Array.isArray(addresses)) tables.set(l.table, addresses.map(String));
    });
    if (tables.size < msg.lookups.length) notes.push("Solana didn't return the transaction's address tables, so some accounts are unnamed.");
  }
  const keys = allKeys(msg, tables);

  const programs = [...new Set(msg.instructions.map((ix) => msg.staticKeys[ix.programIndex]))].map((id) => ({ id, name: PROGRAM_NAMES[id] ?? null }));
  let computeUnitLimit: number | null = null;
  let jup: JupiterSwap | null = null;
  for (const ix of msg.instructions) {
    const program = msg.staticKeys[ix.programIndex];
    if (program === COMPUTE_BUDGET) computeUnitLimit = computeBudget(ix).unitLimit ?? computeUnitLimit;
    if (program === JUPITER_V6) jup = readJupiterSwap(ix) ?? jup;
  }
  if (!jup && programs.some((p) => p.id === JUPITER_V6)) notes.push("We couldn't read the amounts inside Jupiter's instruction.");

  let swap: Described["swap"] = null;
  if (jup) {
    const sourceKey = keys[jup.sourceIndex] ?? null;
    const destKey = keys[jup.destinationIndex] ?? null;
    let source: TokenAccount | null = null;
    let destination: TokenAccount | null = null;
    const wanted = [sourceKey, destKey].filter((k): k is string => !!k);
    if (wanted.length) {
      const reply = await call("getMultipleAccounts", [wanted, { encoding: "jsonParsed" }]);
      const values = reply.ok ? dig(reply.result, "value") : null;
      if (Array.isArray(values)) {
        if (sourceKey) source = tokenAccount(sourceKey, values[0]);
        if (destKey) destination = tokenAccount(destKey, values[sourceKey ? 1 : 0]);
      } else {
        notes.push("Solana didn't say what the token accounts in it hold.");
      }
    }
    const { inAmountRaw, quotedOutRaw, minOutRaw, sourceIndex: _s, destinationIndex: _d, ...rest } = jup;
    swap = { ...rest, inAmountRaw: String(inAmountRaw), quotedOutRaw: String(quotedOutRaw), minOutRaw: String(minOutRaw), source, destination };
  }

  return {
    signer: msg.staticKeys[0],
    unsigned: msg.unsigned,
    signaturesRequired: msg.signaturesRequired,
    programs,
    computeUnitLimit,
    swap,
    lookupTables: msg.lookups.map((l) => l.table),
    note: notes.length ? notes.join(" ") : null,
  };
}
