// The one number formatter for everything on screen (ROOT-FIX section 1). No cents, no decimal percentages:
// whole dollars, compact for big values ($1.2K, $3.4M), whole percentages, token prices to 2 significant digits.
const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function compactNumber(abs: number): string {
  const [div, unit] = abs >= 1e9 ? [1e9, "B"] : abs >= 1e6 ? [1e6, "M"] : [1e3, "K"];
  const v = abs / div;
  const text = v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
  return `${text}${unit}`;
}

/** "$87", "$1,000", "$12,500"; "$12M" from ten million up. compact: true also shortens thousands ("$441K", "$1.2K"). */
export function money(n: number, opts: { compact?: boolean; signed?: boolean } = {}): string {
  const abs = Math.abs(n);
  const r = Math.round(abs);
  const body = abs >= 1e7 || (opts.compact && abs >= 1e3) ? compactNumber(abs) : whole.format(r);
  const sign = n < 0 && r !== 0 ? "−" : opts.signed && r !== 0 ? "+" : "";
  return `${sign}$${body}`;
}

/** Rounded down, for a minimum: "at least $4" must never promise more than the chain allows. */
export function moneyFloor(n: number): string {
  return `$${whole.format(Math.floor(n + 1e-9))}`;
}

/** "4%", "−7%", "+22%"; "under 1%" when it rounds to zero but isn't. */
export function pct(n: number, opts: { signed?: boolean } = {}): string {
  const r = Math.round(n);
  if (r === 0) return n === 0 ? "0%" : "under 1%";
  const sign = r < 0 ? "−" : opts.signed ? "+" : "";
  return `${sign}${Math.abs(r)}%`;
}

/** A token price: whole dollars from $1 ("$139"), 2 significant digits in cents below ("45¢", "1.2¢"), "under 1¢" below a cent. */
export function price(n: number): string {
  if (!Number.isFinite(n)) return "–";
  if (n >= 1) return money(n);
  const c = n * 100;
  if (c < 1) return "under 1¢";
  return `${Number(c.toPrecision(2))}¢`;
}

/** "3:47 PM" in the reader's zone, or a fixed one ("3:47 PM PT" with zone "America/Los_Angeles"). */
export function time(d: Date | string | number, zone?: string): string {
  const t = new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
  return zone === "America/Los_Angeles" ? `${t} PT` : t;
}

/** The last 4 characters of an address: "…neJy". The avatar is drawn by the caller. */
export function addr(a: string): string {
  return a.length > 4 ? `…${a.slice(-4)}` : a;
}

/** A whole count with separators: "1,204". */
export function count(n: number): string {
  return whole.format(Math.round(n));
}
