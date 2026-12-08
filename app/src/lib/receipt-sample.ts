// The judge's sample receipt. Judges arrive on weekdays and cannot wait for a Monday, so one real ticket is minted
// here from committed data (src/data/sample-receipt.v1.json, a line of the film log), never from a request. The page
// labels it a replay and never presents it as anyone's receipt.
import sample from "../data/sample-receipt.v1.json" with { type: "json" };
import { isTicker } from "./constants.ts";
import { mintTicket, type Ticket } from "./ticket.ts";

export const SAMPLE_FILE = sample;

export function sampleTicket(): Ticket {
  if (!isTicker(sample.symbol)) throw new Error("sample receipt: unknown name");
  return { ticker: sample.symbol, raw: sample.raw_in, fridayCents: sample.size_usd * 100, quoteCents: sample.quote_cents, at: sample.at, choice: "not-sent", txSig: null };
}

/** The sample's link, or null when this deployment has no secret. */
export const samplePath = (): string | null => mintTicket(sampleTicket());

/** True for exactly the committed sample's fields: the receipt page then gives it the replay label. */
export function isSample(t: Ticket): boolean {
  const s = sampleTicket();
  return t.ticker === s.ticker && t.raw === s.raw && t.fridayCents === s.fridayCents && t.quoteCents === s.quoteCents && t.at === s.at && t.choice === s.choice;
}
