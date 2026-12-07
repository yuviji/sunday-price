// The share card: spec (what it says), layout (where it sits) and the X post text. Pure, so tests can check them
// without drawing. card-image.ts draws it; the figure is the page's own sell quote (answer.ts sizeAndQuote).
//
// Look and rules come from design/mocks (sunday.css, layout-check.mjs): 1200 × 628, three text elements, type of at
// least 45px in the file, nothing in the bottom-left fifth (X lays the link's domain there), no overlap. Rule:
// the card carries no day, time, credit or Friday label; the post text dates it.
import { ASCENT, CUTS, DESCENT } from "./card-metrics.ts";
import { type Ticker, UNAVAILABLE } from "./constants.ts";
import { sellLabel } from "./copy.ts";
import { usd, usdAmount } from "./format.ts";
import type { QuoteView } from "./answer.ts";

export const CARD_W = 1200;
export const CARD_H = 628;
export const FLOOR_PX = 45;
export const MARGIN = 64;
/** X lays the link's domain over the bottom-left of the image: nothing may sit at x < 240, y > 502. */
export const CORNER = { right: 240, top: 502 };
const BOTTOM = CARD_H - 40;
/** The most ink-to-ink distance the layout asks for between the figure and what sits above or below it, in the file. */
export const INK_GAP = 12;
export const MIN_INK_GAP = 8;

export const COLORS = { page: "#f3b299", ink: "#1c1410", brown: "#55301f", risk: "#7a1408" } as const;
const TRACK = -0.015; // em, the card's letter spacing
const FIGURE_TRACK = -0.035;

export const NO_QUOTE_WORD = "No quote right now";
export const CANT_SELL_WORD = "Can’t sell";

export type CardInput = {
  ticker: Ticker;
  amount: number;
  fridayOk: boolean;
  quote: QuoteView;
  /** Dev-only test state: the card carries a TEST stamp. */
  test?: string | null;
};

export type CardState = "figure" | "cant-sell" | "no-quote";

export type CardSpec = {
  ticker: Ticker;
  /** Line one after the ticker: "Friday: $1,000" or "Last close unavailable". */
  head: string;
  /** Line two: "Sell it now:" or "Sell $100 now:". */
  label: string;
  /** The hero slot: the figure, or (no figure) the page's verdict words. */
  big: string;
  state: CardState;
  stamp: string | null;
  /** Only a live figure or Jupiter's own no-route answer may be cached. An outage never. */
  cacheControl: string;
};

export const CACHE_OK = "public, s-maxage=60, stale-while-revalidate=60";
export const CACHE_NONE = "no-store";

export function cardSpec(input: CardInput): CardSpec {
  const { ticker, amount, fridayOk, quote } = input;
  const state: CardState = quote.kind === "ok" ? "figure" : quote.kind === "cant_sell" ? "cant-sell" : "no-quote";
  return {
    ticker,
    head: fridayOk ? `Friday: ${usdAmount(amount)}` : UNAVAILABLE,
    label: sellLabel(fridayOk, amount),
    big: quote.kind === "ok" ? usd(quote.outUsdc) : quote.kind === "cant_sell" ? CANT_SELL_WORD : NO_QUOTE_WORD,
    state,
    stamp: input.test ? "TEST" : null,
    cacheControl: state === "no-quote" ? CACHE_NONE : CACHE_OK,
  };
}

// ---------- layout ----------

export type Run = { text: string; weight: number; size: number };
/** Width of text in px, with the card's tracking. */
export function textWidth(text: string, weight: number, size: number, track: number): number {
  const cut = CUTS[weight];
  let em = 0;
  for (const ch of text) em += (cut.adv[ch] ?? cut.adv["0"]) + track;
  return em * size;
}

function ink(text: string, weight: number) {
  const cut = CUTS[weight];
  const chars = [...text].filter((c) => c.trim());
  return { top: Math.max(...chars.map((c) => cut.top[c] ?? 0)), bottom: Math.max(...chars.map((c) => cut.bottom[c] ?? 0)) };
}

/** Where a line box of height `box` puts its baseline: the browser's rule, from the font's own ascent and descent. */
const baselineIn = (top: number, box: number, size: number) => top + (box - (ASCENT + DESCENT) * size) / 2 + ASCENT * size;
const topFor = (baseline: number, box: number, size: number) => baseline - (box - (ASCENT + DESCENT) * size) / 2 - ASCENT * size;

export type Block = {
  /** Text box: where the drawing code puts it. */
  left: number;
  top: number;
  box: number;
  size: number;
  /** The drawn ink, in the file's pixels. */
  ink: { left: number; right: number; top: number; bottom: number };
};

export type Layout = {
  head: Block & { tickerWidth: number; gap: number; restWidth: number };
  label: Block;
  big: Block & { weight: number };
  /** Can’t sell's blocked glyph (the page's, circle and slash): ink diameter and where it sits. Not a text element. */
  glyph: { left: number; top: number; diameter: number; ink: Block["ink"] } | null;
  stamp: (Block & { width: number; height: number }) | null;
};

const HEAD_SIZE = 64;
const LABEL_SIZE = 50;
const HEAD_GAP = 16; // the ticker's margin plus the space, as measured on design/screens/sunday-card-hero@2x.png
const BIG_CAP = 340;
const WORD_CAP = 190;
const GLYPH_GAP = 0.2;

export function cardLayout(spec: CardSpec): Layout {
  // Line one: ticker bold, then the rest in press brown.
  const headBox = HEAD_SIZE;
  const headTop = 52;
  const headBase = baselineIn(headTop, headBox, HEAD_SIZE);
  const tickerWidth = textWidth(spec.ticker, 800, HEAD_SIZE, TRACK);
  const restWidth = textWidth(spec.head, 500, HEAD_SIZE, TRACK);
  const headInk = ink(spec.ticker, 800);
  const headRestInk = ink(spec.head, 500);
  const head = {
    left: MARGIN,
    top: headTop,
    box: headBox,
    size: HEAD_SIZE,
    tickerWidth,
    gap: HEAD_GAP,
    restWidth,
    ink: {
      left: MARGIN,
      right: MARGIN + tickerWidth + HEAD_GAP + restWidth,
      top: headBase - Math.max(headInk.top, headRestInk.top) * HEAD_SIZE,
      bottom: headBase + Math.max(headInk.bottom, headRestInk.bottom) * HEAD_SIZE,
    },
  };

  // Line two.
  const labelTop = head.top + head.box + 40;
  const labelBase = baselineIn(labelTop, LABEL_SIZE, LABEL_SIZE);
  const labelInk = ink(spec.label, 600);
  const label: Block = {
    left: MARGIN,
    top: labelTop,
    box: LABEL_SIZE,
    size: LABEL_SIZE,
    ink: { left: MARGIN, right: MARGIN + textWidth(spec.label, 600, LABEL_SIZE, TRACK), top: labelBase - labelInk.top * LABEL_SIZE, bottom: labelBase + labelInk.bottom * LABEL_SIZE },
  };

  // The big slot: as wide as the column, then no taller than the room between the label and X's corner.
  const weight = 750;
  const bigInk = ink(spec.big, weight);
  const em = textWidth(spec.big, weight, 1, FIGURE_TRACK);
  const roomTop = label.ink.bottom + INK_GAP;
  const roomBottom = CORNER.top - INK_GAP;
  const hasGlyph = spec.state === "cant-sell";
  // The glyph is as tall as the word's ink, with a gap of a fifth of that to the word; both scale with the size.
  const inkEm = bigInk.top + bigInk.bottom;
  const glyphEm = hasGlyph ? inkEm * (1 + GLYPH_GAP) : 0;
  const size = Math.min(spec.state === "figure" ? BIG_CAP : WORD_CAP, (CARD_W - 2 * MARGIN) / (em + glyphEm), (roomBottom - roomTop) / inkEm);
  const inkTop = roomTop + (roomBottom - roomTop - inkEm * size) / 2;
  const base = inkTop + bigInk.top * size;
  const boxH = Math.round(size);
  const left = MARGIN + FIGURE_TRACK * size + glyphEm * size;
  const big = {
    left,
    top: topFor(base, boxH, size),
    box: boxH,
    size,
    weight,
    ink: { left, right: left + em * size, top: inkTop, bottom: base + bigInk.bottom * size },
  };

  const diameter = inkEm * size;
  const glyph = hasGlyph
    ? { left: MARGIN, top: inkTop, diameter, ink: { left: MARGIN, right: MARGIN + diameter, top: inkTop, bottom: inkTop + diameter } }
    : null;

  let stamp: Layout["stamp"] = null;
  if (spec.stamp) {
    const width = textWidth(spec.stamp, 800, FLOOR_PX, 0) + 28;
    const height = 58;
    const l = CARD_W - MARGIN - width;
    const t = BOTTOM - height;
    stamp = { left: l, top: t, box: 50, size: FLOOR_PX, width, height, ink: { left: l, right: l + width, top: t, bottom: t + height } };
  }
  return { head, label, big, glyph, stamp };
}

const blocks = (l: Layout) => [
  { what: "the head line", ...l.head.ink, size: l.head.size },
  { what: "the label", ...l.label.ink, size: l.label.size },
  { what: "the figure", ...l.big.ink, size: l.big.size },
  ...(l.glyph ? [{ what: "the glyph", ...l.glyph.ink, size: l.glyph.diameter }] : []),
  ...(l.stamp ? [{ what: "the stamp", ...l.stamp.ink, size: l.stamp.size }] : []),
];

/** The layout rules from design/mocks/layout-check.mjs, as a list of what breaks them. Empty when the card is fine. */
export function layoutProblems(l: Layout): string[] {
  const out: string[] = [];
  const all = blocks(l);
  for (const b of all) {
    if (b.size < FLOOR_PX) out.push(`${b.what} is ${b.size.toFixed(1)}px, under the ${FLOOR_PX}px floor`);
    if (b.right > CARD_W - MARGIN + 0.5) out.push(`${b.what} runs past the right margin (${b.right.toFixed(1)})`);
    if (b.what !== "the stamp" && b.left < CORNER.right && b.bottom > CORNER.top) out.push(`${b.what} is in the bottom-left fifth`);
    if (b.bottom > BOTTOM) out.push(`${b.what} runs into the bottom margin`);
  }
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1) out.push(`${a.what} overlaps ${b.what}`);
    }
  }
  const gapAbove = l.big.ink.top - l.label.ink.bottom;
  const gapBelow = CORNER.top - l.big.ink.bottom;
  if (gapAbove < MIN_INK_GAP) out.push(`the figure's ink is ${gapAbove.toFixed(1)}px under the label (needs ${MIN_INK_GAP})`);
  if (gapBelow < MIN_INK_GAP) out.push(`the figure's ink is ${gapBelow.toFixed(1)}px over X's corner (needs ${MIN_INK_GAP})`);
  return out;
}
