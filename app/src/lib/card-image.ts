// Draws the share card (card.ts decides what it says and where) with next/og. Every text sits at an absolute spot the
// layout function worked out, so what the tests check is what is drawn. No JSX: node's test runner reads this file.
import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og.js";
import { CARD_H, CARD_W, COLORS, type CardSpec, type GenericSpec, type Layout, cardLayout, genericLayout } from "./card.ts";

/** The 750 cut registers as weight 700: next/og only takes the hundreds. The card asks for 700 where the mock-up asks for 750. Each URL is a literal so the bundler ships the file with the route. */
const CUTS = [
  { url: new URL("../app/fonts/LibreFranklin-500.ttf", import.meta.url), weight: 500 },
  { url: new URL("../app/fonts/LibreFranklin-600.ttf", import.meta.url), weight: 600 },
  { url: new URL("../app/fonts/LibreFranklin-750.ttf", import.meta.url), weight: 700 },
  { url: new URL("../app/fonts/LibreFranklin-800.ttf", import.meta.url), weight: 800 },
] as const;
let fonts: Promise<{ name: string; data: Buffer; weight: (typeof CUTS)[number]["weight"]; style: "normal" }[]> | null = null;

function loadFonts() {
  fonts ??= Promise.all(
    CUTS.map(async ({ url, weight }) => ({
      name: "Libre Franklin",
      data: await readFile(/* turbopackIgnore: true */ url),
      weight,
      style: "normal" as const,
    })),
  ).catch((err) => {
    fonts = null;
    throw err;
  });
  return fonts;
}

type El = { type: string; props: Record<string, unknown> };
const el = (type: string, style: Record<string, unknown>, children?: unknown): El => ({ type, props: { style, children } });

const text = (left: number, top: number, box: number, size: number, weight: number, color: string, track: number, children: unknown, extra: Record<string, unknown> = {}) =>
  el(
    "div",
    { position: "absolute", left, top, height: box, display: "flex", alignItems: "flex-start", whiteSpace: "nowrap", fontSize: size, lineHeight: `${box}px`, fontWeight: weight, color, letterSpacing: track * size, ...extra },
    children,
  );

/** The page's blocked glyph (glyph.tsx: circle and slash, stroke 2.25 of 24) as an SVG sized so its ink is `diameter` wide. */
function blockedGlyph(g: NonNullable<Layout["glyph"]>): El {
  const ink = 2 * 9 + 2.25; // circle r=9 plus its stroke, in the 24-unit view box
  const size = (g.diameter * 24) / ink;
  const offset = (size - g.diameter) / 2;
  const svg: El = {
    type: "svg",
    props: {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: COLORS.risk,
      strokeWidth: 2.25,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      children: [
        { type: "circle", props: { cx: 12, cy: 12, r: 9 } },
        { type: "path", props: { d: "M5.6 5.6l12.8 12.8" } },
      ],
    },
  };
  return el("div", { position: "absolute", left: g.left - offset, top: g.top - offset, width: size, height: size, display: "flex" }, [svg]);
}

/** The element tree: exactly three text blocks (the first is the ticker and its Friday words on one line), plus a TEST stamp in dev. */
export function cardTree(spec: CardSpec, l: Layout = cardLayout(spec)): El {
  const head = text(l.head.left, l.head.top, l.head.box, l.head.size, 500, COLORS.brown, -0.015, [
    el("div", { display: "flex", fontWeight: 800, color: COLORS.ink, marginRight: l.head.gap }, spec.ticker),
    el("div", { display: "flex" }, spec.head),
  ]);
  const label = text(l.label.left, l.label.top, l.label.box, l.label.size, 600, COLORS.brown, -0.015, spec.label);
  const bigColor = spec.state === "cant-sell" ? COLORS.risk : COLORS.ink;
  const big = text(l.big.left, l.big.top, l.big.box, l.big.size, 700, bigColor, -0.035, spec.big);
  const glyph = l.glyph ? [blockedGlyph(l.glyph)] : [];
  const stamp = l.stamp
    ? [el("div", { position: "absolute", left: l.stamp.left, top: l.stamp.top, width: l.stamp.width, height: l.stamp.height, display: "flex", alignItems: "center", justifyContent: "center", background: COLORS.ink, color: COLORS.page, fontSize: l.stamp.size, fontWeight: 800, lineHeight: "50px" }, spec.stamp)]
    : [];
  return el("div", { position: "relative", display: "flex", width: CARD_W, height: CARD_H, background: COLORS.page, fontFamily: "Libre Franklin" }, [head, label, big, ...glyph, ...stamp]);
}

/** The figure-free card: one text element per line (a mark and a headline, or the site card's three lines). */
export function genericTree(spec: GenericSpec, l = genericLayout(spec)): El {
  const lines = l.lines.map((b, i) => text(b.left, b.top, b.box, b.size, spec.lines[i].weight === 600 ? 600 : 800, COLORS[spec.lines[i].color], -0.015, b.text));
  return el("div", { position: "relative", display: "flex", width: CARD_W, height: CARD_H, background: COLORS.page, fontFamily: "Libre Franklin" }, lines);
}

/** The card as a PNG, 1200 × 628. */
export async function renderCardPng(spec: CardSpec | GenericSpec): Promise<Uint8Array> {
  const tree = spec.state === "generic" ? genericTree(spec) : cardTree(spec);
  const image = new ImageResponse(tree as never, { width: CARD_W, height: CARD_H, fonts: await loadFonts(), emoji: "twemoji" });
  return new Uint8Array(await image.arrayBuffer());
}
