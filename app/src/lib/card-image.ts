// Draws the share card (card.ts decides what it says and where) with next/og. Every text sits at an absolute spot the
// layout function worked out, so what the tests check is what is drawn. No JSX: node's test runner reads this file.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og.js";
import { CARD_H, CARD_W, COLORS, type CardSpec, type Layout, cardLayout } from "./card.ts";

/** The 750 cut registers as weight 700: next/og only takes the hundreds. The card asks for 700 where the mock-up asks for 750. */
const CUTS = [
  { file: 500, weight: 500 },
  { file: 600, weight: 600 },
  { file: 750, weight: 700 },
  { file: 800, weight: 800 },
] as const;
let fonts: Promise<{ name: string; data: Buffer; weight: (typeof CUTS)[number]["weight"]; style: "normal" }[]> | null = null;

function loadFonts() {
  fonts ??= Promise.all(
    CUTS.map(async ({ file, weight }) => ({
      name: "Libre Franklin",
      data: await readFile(join(process.cwd(), "src/app/fonts", `LibreFranklin-${file}.ttf`)),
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

/** The element tree: exactly three text blocks (the first is the ticker and its Friday words on one line), plus a TEST stamp in dev. */
export function cardTree(spec: CardSpec, l: Layout = cardLayout(spec)): El {
  const head = text(l.head.left, l.head.top, l.head.box, l.head.size, 500, COLORS.brown, -0.015, [
    el("div", { display: "flex", fontWeight: 800, color: COLORS.ink, marginRight: l.head.gap }, spec.ticker),
    el("div", { display: "flex" }, spec.head),
  ]);
  const label = text(l.label.left, l.label.top, l.label.box, l.label.size, 600, COLORS.brown, -0.015, spec.label);
  const big = text(l.big.left, l.big.top, l.big.box, l.big.size, 700, COLORS.ink, -0.035, spec.big);
  const stamp = l.stamp
    ? [el("div", { position: "absolute", left: l.stamp.left, top: l.stamp.top, width: l.stamp.width, height: l.stamp.height, display: "flex", alignItems: "center", justifyContent: "center", background: COLORS.ink, color: COLORS.page, fontSize: l.stamp.size, fontWeight: 800, lineHeight: "50px" }, spec.stamp)]
    : [];
  return el("div", { position: "relative", display: "flex", width: CARD_W, height: CARD_H, background: COLORS.page, fontFamily: "Libre Franklin" }, [head, label, big, ...stamp]);
}

/** The card as a PNG, 1200 × 628. */
export async function renderCardPng(spec: CardSpec): Promise<Uint8Array> {
  const image = new ImageResponse(cardTree(spec) as never, { width: CARD_W, height: CARD_H, fonts: await loadFonts(), emoji: "twemoji" });
  return new Uint8Array(await image.arrayBuffer());
}
