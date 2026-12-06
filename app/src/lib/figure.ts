// Width of the big figure in em, so CSS can size it to fill the column without measuring in the browser.
// Libre Franklin's digits are proportional even with "tnum" on, so a per-character guess under- or over-fills.
// Advances measured in Chrome on the .figure style (weight 750, letter-spacing -0.035em), Dec 5 2026.
const ADVANCE: Record<string, number> = {
  "0": 0.677, "1": 0.481, "2": 0.616, "3": 0.637, "4": 0.661, "5": 0.645, "6": 0.654, "7": 0.587, "8": 0.651, "9": 0.653,
  $: 0.628, ".": 0.223, ",": 0.224,
};

/** Em width of a figure such as "$96.34". Unknown characters count as the widest digit. */
export function figureEm(text: string): number {
  let em = 0;
  for (const ch of text) em += ADVANCE[ch] ?? ADVANCE["0"];
  return Math.round(em * 1000) / 1000;
}
