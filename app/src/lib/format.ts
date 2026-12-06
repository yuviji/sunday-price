const PT = "America/Los_Angeles";

const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "$96.78", "$1,001.66". */
export function usd(value: number): string {
  return cents.format(value);
}

/** Whole dollars when whole: "$100", "$1,000", "$12.50". */
export function usdAmount(value: number): string {
  return Number.isInteger(value) ? `$${value.toLocaleString("en-US")}` : usd(value);
}

/** "$2.26M", "$441K", "$950". */
export function usdCompact(value: number): string {
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${Math.round(value / 1e3)}K`;
  return `$${Math.round(value)}`;
}

function inPt(iso: string | number, options: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleString("en-US", { timeZone: PT, ...options });
}

/** "12:59 PM PT" */
export function ptTime(iso: string | number): string {
  return `${inPt(iso, { hour: "numeric", minute: "2-digit" })} PT`;
}

/** "Quoted Sunday 1:04 PM PT", the card's wording, from the quote's own time. */
export function quotedLine(iso: string | number): string {
  return `Quoted ${inPt(iso, { weekday: "long" })} ${ptTime(iso)}`;
}

/** "49iM…tyw6" */
export function shortAddress(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

/** "0.7195" — enough digits to be honest about a fraction of a share. */
export function shares(value: number): string {
  return value.toLocaleString("en-US", { maximumSignificantDigits: 4, minimumSignificantDigits: 4 });
}

/** Parse what someone typed into the amount box. Commas and a leading $ are fine. */
export function parseAmount(text: string | null | undefined): number | null {
  if (text == null) return null;
  const cleaned = String(text).replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}
