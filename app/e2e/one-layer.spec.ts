// One-layer guard (ROOT-FIX section 4). Runs against a live build: BASE_URL=http://localhost:3000 npm run e2e.
// For every route and key state at 390, 1440 and 320 it checks:
//   1. nothing floats over the page (no dialogs, sheets or toasts; only [data-chrome] is fixed or sticky; no page-sized layer
//      in another colour),
//   2. no underlined links in main, except [data-credit] and links inside an explicit prose fold ([data-prose]),
//   3. no cents and no decimal percentages in visible text or aria-labels (compact $1.2K is the only allowed decimal),
//   4. no dark flash 100ms into a push (the picker) or a tab switch,
//   5. fit (see fit() below): no sideways overflow, no clipped or spilled text, chip rows fit or are peeking carousels,
//      and no success text.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const WALLET = "D91DXyM7vvqy2TmiGporooUAiz8HxSjdCEmSLdCRneJy";
const WIDTHS = [390, 1440, 320] as const;
const HEIGHT: Record<number, number> = { 390: 844, 1440: 900, 320: 640 };

function chrome(): string {
  const set = process.env.CHROME_PATH ?? process.env.CHROME;
  if (set) return set;
  const found = ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
  if (!found) throw new Error("Chrome not found; set CHROME_PATH");
  return found;
}

type Step = (page: Page) => Promise<void>;
type State = { name: string; path: string; steps?: Step[] };

const click = (selector: string): Step => async (page) => {
  await page.waitForSelector(selector, { visible: true, timeout: 15_000 });
  await page.click(selector);
  await new Promise((r) => setTimeout(r, 450));
};
const openFolds: Step = async (page) => {
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) document.querySelectorAll("details").forEach((d) => (d.open = true));
  });
  await new Promise((r) => setTimeout(r, 200));
};
const waitFor = (selector: string, timeout = 30_000): Step => async (page) => {
  await page.waitForSelector(selector, { visible: true, timeout });
  await new Promise((r) => setTimeout(r, 300));
};
const press = (selector: string): Step => async (page) => {
  await page.waitForSelector(selector, { visible: true, timeout: 15_000 });
  await page.click(selector);
};

const FLIP = ".flip:not(.is-back) .face-front .flip-hit";
const PICKER = "[data-picker-trigger]";
const PICKER_SCREEN = "[data-screen='picker']";

const STATES: State[] = [
  { name: "home", path: "/" },
  { name: "home flipped", path: "/", steps: [click(FLIP)] },
  { name: "home fold open", path: "/", steps: [openFolds] },
  { name: "home amount editor", path: "/", steps: [click(".stub-amount")] },
  { name: "home picker screen", path: "/", steps: [click(PICKER), waitFor(PICKER_SCREEN, 5_000)] },
  { name: "TSLAx", path: "/TSLAx" },
  { name: "AAPLx $10", path: "/AAPLx?amount=10" },
  { name: "bad amount notice", path: "/NVDAx?amount=abc" },
  { name: "too big", path: "/CRCLx?amount=900000" },
  { name: "replay", path: "/replay" },
  { name: "replay TSLAx", path: "/replay?t=TSLAx" },
  { name: "replay flipped", path: "/replay", steps: [click(FLIP)] },
  { name: "replay fold open", path: "/replay", steps: [openFolds] },
  { name: "replay amount editor", path: "/replay", steps: [click(".h-amount")] },
  { name: "replay picker screen", path: "/replay", steps: [click(PICKER), waitFor(PICKER_SCREEN, 5_000)] },
  { name: "record", path: "/record" },
  { name: "record flipped", path: "/record", steps: [click(FLIP)] },
  { name: "record fold open", path: "/record", steps: [openFolds] },
  { name: "stocks", path: "/stocks" },
  { name: "stocks all", path: "/stocks?all=1", steps: [openFolds] },
  { name: "stock NVDAx", path: "/stocks/NVDAx" },
  { name: "stock NVDAx flipped", path: "/stocks/NVDAx", steps: [click(FLIP), openFolds] },
  { name: "stock thin", path: "/stocks/AMZNx?size=100000" },
  { name: "wallet empty", path: "/holdings" },
  { name: "wallet empty submit", path: "/holdings?wallet=" },
  { name: "wallet bad address", path: "/holdings?wallet=nope" },
  { name: "wallet with stocks", path: `/holdings?wallet=${WALLET}`, steps: [openFolds] },
  { name: "decide", path: `/holdings/NVDAx?wallet=${WALLET}`, steps: [openFolds] },
  { name: "decide none", path: `/holdings/SPYx?wallet=${WALLET}` },
  { name: "decide sell pressed", path: `/holdings/NVDAx?wallet=${WALLET}`, steps: [press("[data-sell]"), waitFor(".not-sent", 45_000), openFolds] },
  { name: "receipt empty", path: "/receipt" },
  { name: "404", path: "/no-such-page" },
];

/** Runs in the page: every rule but the dark flash. Returns one line per problem. */
function audit(layout: boolean): string[] {
  const problems: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const shown = (el: Element) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    return !el.closest("[inert]");
  };
  const describeEl = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.className && typeof el.className === "string" ? `.${el.className.trim().split(/\s+/).join(".")}` : ""}`;

  if (layout) {
    const overlays = [...document.querySelectorAll("[role=dialog], [data-overlay], [data-toast], .sheet, .drawer, .modal, .toast")].filter(shown);
    if (overlays.length > 0) problems.push(`1 overlay: ${overlays.length} visible (${overlays.map(describeEl).join(", ")})`);
    const pageBg = getComputedStyle(document.body).backgroundColor;
    for (const el of document.querySelectorAll("body *")) {
      const s = getComputedStyle(el);
      if ((s.position === "fixed" || s.position === "sticky") && shown(el) && !el.closest("[data-chrome]")) problems.push(`1 floating: ${describeEl(el)} is ${s.position}`);
      // A layer over the page: fixed, or absolute against the page itself (a flip face is absolute inside its card, not over the page).
      const layer = s.position === "fixed" || (s.position === "absolute" && (el as HTMLElement).offsetParent && ["BODY", "HTML"].includes((el as HTMLElement).offsetParent!.tagName));
      if (!layer || !shown(el) || el.closest("[data-chrome]")) continue;
      const bg = s.backgroundColor;
      if (bg === "rgba(0, 0, 0, 0)" || bg === "transparent" || bg === pageBg) continue;
      const r = el.getBoundingClientRect();
      const w = Math.max(0, Math.min(vw, r.right) - Math.max(0, r.left));
      const h = Math.max(0, Math.min(vh, r.bottom) - Math.max(0, r.top));
      if (w * h > 0.4 * vw * vh) problems.push(`1 cover: ${describeEl(el)} covers ${Math.round((100 * w * h) / (vw * vh))}% in ${bg}`);
    }
  }

  const main = document.querySelector("main");
  if (main) {
    for (const a of main.querySelectorAll("a, [role=link]")) {
      if (!shown(a) || a.closest("[data-credit], [data-prose]")) continue;
      if (getComputedStyle(a).textDecorationLine.includes("underline")) problems.push(`2 underlined link: "${(a.textContent ?? "").trim().slice(0, 40)}"`);
    }
  }

  const cents = /\$\d[\d,]*\.\d/;
  const pct = /\d\.\d+%/;
  const compact = /\$\d[\d,]*\.\d+[KMB]\b/g;
  const bad = (t: string) => {
    const s = t.replace(compact, "");
    return cents.test(s) || pct.test(s);
  };
  for (const line of document.body.innerText.split("\n")) if (bad(line)) problems.push(`3 decimal in text: "${line.trim().slice(0, 80)}"`);
  for (const el of document.querySelectorAll("[aria-label], [aria-valuetext]")) {
    if (getComputedStyle(el).display === "none") continue;
    for (const attr of ["aria-label", "aria-valuetext"]) {
      const v = el.getAttribute(attr);
      if (v && bad(v)) problems.push(`3 decimal in ${attr}: "${v.slice(0, 80)}"`);
    }
  }
  return [...new Set(problems)];
}

/**
 * Runs in the page: the fit guard. Returns one line per problem.
 *   a. the page never scrolls sideways, and nothing reaches past the viewport unless it sits in an overflow-x scroll box;
 *   b. no text spills out of its box, is cut by a parent, or ends in an ellipsis without the full text reachable;
 *   c. every row of chips, pills, tabs or tags fits on one line, or is a carousel: overflow-x auto, x mandatory snap,
 *      start-aligned items, no scrollbar, and the next item peeking about 40px; no chip's text wraps or is clipped;
 *   d. no success text: the Notice is for errors only, and no "copied", "saved" or "success" line is shown.
 */
function fit(): string[] {
  const problems: string[] = [];
  const vw = document.documentElement.clientWidth;
  const shown = (el: Element) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    return !el.closest("[inert]");
  };
  const name = (el: Element) => `${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/).join(".")}` : ""}`;
  const scrollsX = (el: Element) => /auto|scroll/.test(getComputedStyle(el).overflowX);
  const root = (el: Element) => el === document.documentElement || el === document.body;
  // Screen-reader-only boxes are clipped on purpose.
  const hiddenText = (el: Element) => !!el.closest(".sr-only, .visually-hidden");
  const inScroller = (el: Element) => {
    for (let p = el.parentElement; p && !root(p); p = p.parentElement) if (scrollsX(p)) return p;
    return null;
  };

  // a. Sideways overflow.
  const sw = document.documentElement.scrollWidth;
  if (sw > window.innerWidth) problems.push(`a page is ${sw}px wide in a ${window.innerWidth}px viewport`);
  for (const el of document.querySelectorAll("body *")) {
    if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
    if (!shown(el) || hiddenText(el) || inScroller(el)) continue;
    const r = el.getBoundingClientRect();
    let left = r.left, right = r.right;
    // A parent that clips (not the page itself) hides what reaches past it.
    for (let p = el.parentElement; p && !root(p); p = p.parentElement) {
      if (/hidden|clip/.test(getComputedStyle(p).overflowX)) {
        const pr = p.getBoundingClientRect();
        left = Math.max(left, pr.left);
        right = Math.min(right, pr.right);
      }
    }
    if (right - left < 1) continue;
    if (right > vw + 1 || left < -1) problems.push(`a ${name(el)} reaches ${left < -1 ? `${Math.round(-left)}px past the left` : `${Math.round(right - vw)}px past the right`} edge`);
  }

  // b. Text overflow.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const checked = new Set<Element>();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? "").trim();
    const parent = n.parentElement;
    if (!text || !parent || ["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(parent.tagName) || !shown(parent) || hiddenText(parent)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
    if (!rects.length) continue;
    const quote = `"${text.slice(0, 40)}"`;
    // Cut by a parent that hides its overflow.
    for (let p: Element | null = parent; p && !root(p); p = p.parentElement) {
      const s = getComputedStyle(p);
      const clipX = /hidden|clip/.test(s.overflowX), clipY = /hidden|clip/.test(s.overflowY);
      if (!clipX && !clipY) continue;
      const pr = p.getBoundingClientRect();
      const cut = rects.some((q) => (clipX && (q.left < pr.left - 1 || q.right > pr.right + 1)) || (clipY && (q.top < pr.top - 1 || q.bottom > pr.bottom + 1)));
      if (cut) { problems.push(`b text ${quote} is cut by ${name(p)}`); break; }
    }
    // Text box overflow, measured on the nearest box that is not inline.
    let box: Element | null = parent;
    while (box && getComputedStyle(box).display.startsWith("inline") && !getComputedStyle(box).display.startsWith("inline-")) box = box.parentElement;
    if (!box || checked.has(box) || box.closest("svg") || scrollsX(box)) continue;
    checked.add(box);
    const s = getComputedStyle(box);
    const over = box.scrollWidth - box.clientWidth;
    if (over > 1 && box.clientWidth > 0) {
      if (s.textOverflow === "ellipsis") {
        const full = `${box.getAttribute("title") ?? ""} ${box.getAttribute("aria-label") ?? ""}`;
        if (!full.includes(text)) problems.push(`b text ${quote} ends in an ellipsis with no full text`);
      } else problems.push(`b text ${quote} spills ${over}px out of ${name(box)}`);
    }
  }

  // c. Chip, pill, tab and tag rows.
  const CHIP = "button, a, label, [role=tab], [role=radio], [role=option], [class*=chip], [class*=pill], [class*=tag], [class*=tab], [class*=preset], [class*=size], [data-card]";
  const ROW = /chips|pills|tags|tabs|presets|sizes|carousel/;
  for (const row of document.querySelectorAll("body *")) {
    if (!shown(row) || row.closest("svg")) continue;
    const s = getComputedStyle(row);
    const flexRow = s.display.includes("flex") && !s.flexDirection.startsWith("column");
    const marked = row.matches("[data-chips], [data-carousel], [role=tablist], [role=radiogroup]") || ROW.test(typeof row.className === "string" ? row.className : "");
    if (!flexRow && !marked) continue;
    const items = [...row.children].filter((c) => shown(c) && c.matches(CHIP) && (c.textContent ?? "").trim().length > 0 && (c.textContent ?? "").trim().length <= 40);
    if (items.length < 2 || items.length < [...row.children].filter(shown).length / 2) continue;
    const label = name(row);
    const rr = row.getBoundingClientRect();
    const carousel = scrollsX(row) && /x/.test(s.scrollSnapType) && /mandatory/.test(s.scrollSnapType);
    for (const item of items) {
      for (const tn of [...item.querySelectorAll("*"), item].flatMap((e) => [...e.childNodes].filter((c) => c.nodeType === 3 && (c.textContent ?? "").trim()))) {
        const rg = document.createRange();
        rg.selectNodeContents(tn);
        if ([...rg.getClientRects()].filter((q) => q.width > 0).length > 1) problems.push(`c chip text "${(tn.textContent ?? "").trim().slice(0, 24)}" wraps in ${label}`);
      }
      const ir = item.getBoundingClientRect();
      if (item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).overflowX !== "visible") problems.push(`c chip "${(item.textContent ?? "").trim().slice(0, 24)}" clips its text in ${label}`);
      if (!carousel && (ir.right > Math.min(rr.right, vw) + 1 || ir.left < Math.max(rr.left, 0) - 1)) problems.push(`c chip "${(item.textContent ?? "").trim().slice(0, 24)}" is clipped by ${label}`);
    }
    if (!carousel) {
      const first = items[0].getBoundingClientRect();
      if (items.some((i) => i.getBoundingClientRect().top >= first.bottom - 1)) problems.push(`c chip row ${label} wraps onto a second line`);
      continue;
    }
    if (s.scrollbarWidth !== "none") problems.push(`c carousel ${label} shows a scrollbar`);
    const align = items.filter((i) => !/start/.test(getComputedStyle(i).scrollSnapAlign));
    if (align.length) problems.push(`c carousel ${label}: ${align.length} items without scroll-snap-align start`);
    if (row.scrollWidth > row.clientWidth + 1) {
      const edge = Math.min(rr.right, vw);
      const straddler = items.find((i) => { const r = i.getBoundingClientRect(); return r.left < edge - 1 && r.right > edge + 1; });
      const peek = straddler ? edge - straddler.getBoundingClientRect().left : 0;
      if (peek < 28 || peek > 56) problems.push(`c carousel ${label} peeks ${Math.round(peek)}px of the next item (about 40px wanted)`);
    }
  }

  // d. No success text.
  for (const el of document.querySelectorAll(".ui-notice:not(.is-error)")) if (shown(el)) problems.push(`d success notice: "${(el.textContent ?? "").trim().slice(0, 60)}"`);
  for (const line of document.body.innerText.split("\n")) if (/\b(copied|success(fully)?|saved|all set)\b/i.test(line)) problems.push(`d success text: "${line.trim().slice(0, 60)}"`);
  return [...new Set(problems)];
}

/** Puts the page's clock at `iso` before any script runs, so the headline and exchange art show that market state. */
async function setClock(page: Page, iso: string) {
  await page.evaluateOnNewDocument((at: number) => {
    const Real = Date;
    const off = at - Real.now();
    class Shifted extends Real {
      constructor(...a: unknown[]) {
        if (a.length) super(...(a as [number]));
        else super(Real.now() + off);
      }
      static now() { return Real.now() + off; }
    }
    (globalThis as { Date: DateConstructor }).Date = Shifted as unknown as DateConstructor;
  }, Date.parse(iso));
}

// Home in each market state (US Eastern): open, a trading-day night, a weekend, and an early close before a holiday.
const CLOCKS: { name: string; iso: string; headline: RegExp }[] = [
  { name: "home open", iso: "2026-12-16T16:00:00Z", headline: /open till 4 PM/ },
  { name: "home closed night", iso: "2026-12-17T03:00:00Z", headline: /closed till 9:30 AM/ },
  { name: "home weekend", iso: "2026-12-19T17:00:00Z", headline: /closed till Monday/ },
  { name: "home early close", iso: "2026-12-24T16:00:00Z", headline: /open till 1 PM/ },
];

let browser: Browser;
let lumPage: Page;

before(async () => {
  browser = await puppeteer.launch({ executablePath: chrome(), args: ["--no-sandbox", "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"], protocolTimeout: 90_000 });
  lumPage = await browser.newPage();
});
after(async () => {
  await browser?.close();
});

async function open(width: number, path: string, clock?: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage();
  if (clock) await setClock(page, clock);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
  await page.setViewport({ width, height: HEIGHT[width], deviceScaleFactor: 1 });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
  await page.goto(BASE + path, { waitUntil: "networkidle2", timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  return { page, errors };
}

async function luminance(png: Uint8Array): Promise<number> {
  const data = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
  return lumPage.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width / 4));
    c.height = Math.max(1, Math.round(img.height / 4));
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return sum / (d.length / 4);
  }, data);
}

for (const width of WIDTHS) {
  describe(`${width}px`, { concurrency: 4 }, () => {
    for (const state of STATES) {
      test(state.name, async (t) => {
        const { page, errors } = await open(width, state.path);
        try {
          for (const step of state.steps ?? []) await step(page);
          const problems = await page.evaluate(audit, true);
          const misfits = await page.evaluate(fit);
          await t.test("one layer", () => assert.deepEqual(problems, [], `${state.path} at ${width}px`));
          await t.test("fits", () => assert.deepEqual(misfits, [], `${state.path} at ${width}px`));
          assert.deepEqual(errors, [], "page errors");
        } finally {
          await page.close();
        }
      });
    }

    for (const clock of CLOCKS) {
      test(clock.name, async (t) => {
        const { page, errors } = await open(width, "/", clock.iso);
        try {
          await page.waitForFunction((re: string) => new RegExp(re).test(document.querySelector("h1")?.textContent ?? ""), { timeout: 5_000 }, clock.headline.source);
          const problems = await page.evaluate(audit, true);
          const misfits = await page.evaluate(fit);
          await t.test("one layer", () => assert.deepEqual(problems, [], `${clock.name} at ${width}px`));
          await t.test("fits", () => assert.deepEqual(misfits, [], `${clock.name} at ${width}px`));
          assert.deepEqual(errors, [], "page errors");
        } finally {
          await page.close();
        }
      });
    }

    test("the comma hugs the stock on /replay, for every stock", async () => {
      const { page } = await open(width, "/replay");
      try {
        for (const t of ["NVDAx", "SPYx", "CRCLx", "TSLAx", "QQQx", "AAPLx"]) {
          await page.goto(`${BASE}/replay?t=${t}`, { waitUntil: "networkidle2" });
          const m = await page.evaluate(() => {
            const chip = document.querySelector<HTMLElement>("[data-picker-trigger]")!;
            const comma = chip.nextSibling!;
            const r = document.createRange();
            r.setStart(comma, 0);
            r.setEnd(comma, 1);
            const c = r.getBoundingClientRect();
            const b = chip.getBoundingClientRect();
            return { text: comma.textContent?.slice(0, 1), gap: c.left - b.right, sameLine: Math.abs(c.bottom - b.bottom) < b.height / 2, h1: document.querySelector("h1")?.textContent ?? "" };
          });
          assert.equal(m.text, ",", `${t}: a comma follows the stock`);
          assert.ok(Math.abs(m.gap) <= 1, `${t}: ${m.gap.toFixed(1)}px between the stock and its comma`);
          assert.ok(m.sameLine, `${t}: comma on the stock's line`);
          assert.match(m.h1, new RegExp(`of ${t}, on Friday, \\w{3} \\d{1,2}\\.`));
        }
        // The ring is keyboard-only: no focus style after a mouse click, a fitted one after Tab.
        await page.click("[data-picker-trigger]");
        await page.goBack();
        await page.waitForSelector("[data-picker-trigger]", { visible: true });
        await page.focus("[data-picker-trigger]");
        await page.keyboard.down("Shift");
        await page.keyboard.press("Tab");
        await page.keyboard.up("Shift");
        await page.keyboard.press("Tab");
        const ring = await page.$eval("[data-picker-trigger]", (el) => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle === "none");
        assert.ok(ring, "keyboard focus shows the fitted bar, no outline box");
      } finally {
        await page.close();
      }
    });

    if (width === 320) return;

    for (const from of ["/replay", "/"]) {
      test(`no dark flash: picker push from ${from}`, async () => {
        const { page } = await open(width, from);
        try {
          await page.waitForSelector(PICKER, { visible: true, timeout: 5_000 });
          await page.click(PICKER);
          await new Promise((r) => setTimeout(r, 100));
          const mid = await luminance(await page.screenshot());
          await page.waitForSelector(PICKER_SCREEN, { visible: true, timeout: 5_000 });
          await new Promise((r) => setTimeout(r, 600));
          const rest = await luminance(await page.screenshot());
          assert.ok(Math.abs(mid - rest) / rest <= 0.1, `mid-push luminance ${mid.toFixed(1)} vs resting ${rest.toFixed(1)}`);
          assert.equal(await page.$eval("[data-chrome='tabbar']", (el) => getComputedStyle(el).display === "none" || (el as HTMLElement).offsetParent === null).catch(() => true), true, "TabBar hidden on the pushed screen");
          await page.goBack();
          await page.waitForSelector(PICKER, { visible: true, timeout: 5_000 });
          await page.waitForFunction(() => !document.querySelector("[data-screen='picker']"), { timeout: 3_000 });
          const problems = await page.evaluate(audit, true);
          assert.deepEqual(problems, [], "after Back");
        } finally {
          await page.close();
        }
      });
    }

    test("picker returns the chosen symbol with the amount kept", async () => {
      const { page } = await open(width, "/replay?a=2500");
      try {
        await page.click(PICKER);
        await page.waitForSelector(PICKER_SCREEN, { visible: true, timeout: 5_000 });
        await page.click("[data-symbol='TSLAx']");
        await page.waitForFunction(() => !document.querySelector("[data-screen='picker']") && /TSLAx/.test(document.querySelector("h1")?.textContent ?? ""), { timeout: 5_000 });
        const h1 = await page.$eval("h1", (el) => el.textContent ?? "");
        assert.match(h1, /\$2,500 of TSLAx, on Friday, \w{3} \d{1,2}\./);
      } finally {
        await page.close();
      }
    });

    test("no dark flash: tab switch", async () => {
      const { page } = await open(width, "/replay");
      try {
        const tab = "[data-chrome='tabbar'] a[href='/stocks'], nav.dock a[href='/stocks']";
        await page.waitForSelector(tab, { visible: true, timeout: 5_000 });
        await page.click(tab);
        await new Promise((r) => setTimeout(r, 100));
        const mid = await luminance(await page.screenshot());
        await page.waitForFunction(() => location.pathname === "/stocks", { timeout: 20_000 });
        await page.waitForNetworkIdle({ idleTime: 300, timeout: 30_000 }).catch(() => {});
        await new Promise((r) => setTimeout(r, 600));
        const rest = await luminance(await page.screenshot());
        assert.ok(Math.abs(mid - rest) / rest <= 0.1, `mid-switch luminance ${mid.toFixed(1)} vs resting ${rest.toFixed(1)}`);
        assert.equal(await page.$("[data-chrome='tabbar']") !== null, true, "the TabBar is [data-chrome='tabbar']");
      } finally {
        await page.close();
      }
    });
  });
}
