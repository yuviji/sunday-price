// Everything the Not sent panel says, as plain data, so tests can read the exact words the page shows.
// This path never has a finished state: the transaction is built, decoded and shown, never signed or sent.
import type { ActionPost } from "./actions.ts";
import { type Ticker, TOKEN_2022, USDC_DECIMALS } from "./constants.ts";
import { shortAddress, tokenCount, usdFloor } from "./format.ts";
import type { Described } from "./tx.ts";

export const NOT_SENT = "Not sent";
export const NOTHING_SENT = "Nothing was signed or sent.";

export type Row = { label: string; value: string; note?: string; mono?: boolean };
export type Panel = { word: string; lead: string; who: string; rows: Row[]; notes: string[]; transaction: string | null };

/** "$680.517730": USDC to the base unit, for the decoded panel. */
export function usdcExact(raw: string): string {
  return `$${(Number(raw) / 10 ** USDC_DECIMALS).toLocaleString("en-US", { minimumFractionDigits: 6, maximumFractionDigits: 6 })}`;
}

/** Jupiter's simulation errors in plain words where we know them; otherwise Jupiter's own text. */
export function plainSimulationError(error: string): string {
  if (/pay transaction fees/i.test(error)) return "Jupiter's simulation: the wallet has no SOL to pay Solana's network charge.";
  return `Jupiter's simulation said: ${error}`;
}

/** The minimum is shown only when the bytes and the Action agree on it. */
export function verifiedMinimum(tx: Described, post: ActionPost): string | null {
  const m = tx.swap?.minOutRaw;
  return m && m === post.details.minOutUsdcRaw ? m : null;
}

/** buttonMinRaw: the minimum on the button that was pressed. The Action refuses to build below it, so it can only be equal or lower. */
export function notSentPanel(post: ActionPost, tx: Described, ticker: Ticker, sharesPerRaw: number, source: "sample" | "wallet", buttonMinRaw: string | null = null): Panel {
  const swap = tx.swap;
  const held = BigInt(post.details.heldRaw);
  const short = held < BigInt(post.details.inAmountRaw);
  const holdsLine = held === 0n ? `holds no ${ticker} yet` : `holds less ${ticker} than this sale`;
  const rows: Row[] = [];

  if (swap) {
    const from = swap.source;
    rows.push({
      label: "Sells",
      value: `${tokenCount(Number(swap.inAmountRaw) * sharesPerRaw)} ${ticker}`,
      note: `${BigInt(swap.inAmountRaw).toLocaleString("en-US")} base units${
        from ? (from.exists ? ` from token account ${shortAddress(from.address)}${from.program === TOKEN_2022 ? " (Token-2022)" : ""}` : ` from this wallet's ${ticker} account, which doesn't exist yet`) : ""
      }`,
    });
  }
  const min = verifiedMinimum(tx, post);
  rows.push(
    min && swap
      ? {
          label: "For at least",
          value: `${usdcExact(min)} in USDC`,
          note: `Jupiter's quote of ${usdcExact(swap.quotedOutRaw)} less ${(swap.slippageBps / 100).toFixed(2)}% slippage. Jupiter's program stops the swap if less would come out.`,
        }
      : { label: "For at least", value: "We couldn't verify the minimum in this transaction" },
  );
  if (swap) {
    const into = swap.destination;
    rows.push({ label: "Into", value: into?.exists ? `USDC account ${shortAddress(into.address)}` : "A USDC account this transaction opens" });
  }
  rows.push({ label: "Signer", value: shortAddress(tx.signer), mono: true, note: `${tx.signaturesRequired} signature needed, ${tx.unsigned ? "none" : "some"} present` });
  rows.push({ label: "Programs", value: tx.programs.map((p) => p.name ?? shortAddress(p.id)).join(", ") });

  const sim = post.details.simulationError;
  const slot = post.details.simulationSlot === null ? "" : ` Slot ${post.details.simulationSlot.toLocaleString("en-US")}.`;
  if (sim === null) {
    rows.push({ label: "Jupiter's check", value: "Simulated on mainnet with no error", note: slot.trim() || undefined });
  } else if (post.details.sample && short) {
    rows.push({ label: "Jupiter's check", value: "This would fail today", note: `Our demo wallet ${holdsLine}. ${plainSimulationError(sim)}${slot}` });
  } else {
    rows.push({ label: "Jupiter's check", value: "Simulated on mainnet: this would fail", note: `${plainSimulationError(sim)}${slot}` });
  }
  if (post.details.lastValidBlockHeight !== null) {
    rows.push({ label: "Expires", value: `After block ${post.details.lastValidBlockHeight.toLocaleString("en-US")}`, note: "About a minute after it was built. After that nobody can use it." });
  }

  const who =
    source === "sample"
      ? `Nobody holds the sample basket, so we built this for our own demo wallet (${shortAddress(post.details.account)}). ${
          !short ? "This page never signs." : held === 0n ? "It's empty today, so this would fail if anyone signed it." : `It ${holdsLine}, so this would fail if anyone signed it.`
        }`
      : "Built for the wallet you pasted. Only its owner can sign it, in their own wallet. This page can't.";

  const notes = tx.note ? [tx.note] : [];
  if (min && buttonMinRaw && BigInt(min) > BigInt(buttonMinRaw)) {
    const over = `${usdcExact(String(BigInt(min) - BigInt(buttonMinRaw)))} above the button's ${usdFloor(Number(buttonMinRaw) / 10 ** USDC_DECIMALS)}`;
    notes.unshift(
      post.details.slippageBps >= 50
        ? `${over}: the price rose since the page loaded, so Jupiter's usual 0.50% allowance already lands above it. The chain enforces this transaction's own minimum.`
        : `${over}: Jupiter sets slippage in whole steps of 0.01%, and this is the nearest step at or above the button. The chain enforces this transaction's own minimum.`,
    );
  }

  return {
    word: NOT_SENT,
    lead: `This is Jupiter's real mainnet sale transaction. ${NOTHING_SENT}`,
    who,
    rows,
    notes,
    transaction: post.transaction,
  };
}

export function noTransactionPanel(message: string): Panel {
  return { word: "No transaction", lead: `${message} ${NOTHING_SENT}`, who: "", rows: [], notes: [], transaction: null };
}
