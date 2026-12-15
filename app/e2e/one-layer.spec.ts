// One-layer guard (ROOT-FIX section 4). Runs against a live build: BASE_URL=http://localhost:3000 npm run e2e.
// For every route and key state at 390, 1440 and 320 it checks:
//   1. nothing floats over the page (no dialogs, sheets or toasts; only [data-chrome] is fixed or sticky; no page-sized layer
//      in another colour),
//   2. no underlined links in main, except [data-credit] and links inside an explicit prose fold ([data-prose]),
//   3. no cents and no decimal percentages in visible text or aria-labels (compact $1.2K is the only allowed decimal),
//   4. no dark flash 100ms into a push (the picker) or a tab switch.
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
  { name: "decide sell pressed", path: `/holdings/NVDAx?wallet=${WALLET}`, steps: [press(".btn.sell, [data-sell]"), waitFor(".not-sent", 45_000), openFolds] },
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

let browser: Browser;
let lumPage: Page;

before(async () => {
  browser = await puppeteer.launch({ executablePath: chrome(), args: ["--no-sandbox", "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"], protocolTimeout: 90_000 });
  lumPage = await browser.newPage();
});
after(async () => {
  await browser?.close();
});

async function open(width: number, path: string): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage();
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
      test(state.name, async () => {
        const { page, errors } = await open(width, state.path);
        try {
          for (const step of state.steps ?? []) await step(page);
          const problems = await page.evaluate(audit, true);
          assert.deepEqual(problems, [], `${state.path} at ${width}px`);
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
