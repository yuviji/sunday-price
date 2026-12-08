import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { signFields } from "../src/lib/sign.ts";
import { type MondayOutcome } from "../src/lib/monday.ts";
import { type Deps, MONDAY_ROW_LABEL, NO_PRICE, NOT_SENT_LINE, openReceipt, pageModel, pageText, SAMPLE_TITLE, SETTLING_S } from "../src/lib/receipt.ts";
import { isSample, SAMPLE_FILE, sampleTicket, samplePath } from "../src/lib/receipt-sample.ts";
import { readSale, readSaleTx } from "../src/lib/sale-tx.ts";
import { type Choice, mintTicket, readTicket, signTicket, type Ticket, verifyTicket } from "../src/lib/ticket.ts";

const SECRET = "test-secret-test-secret-test-secret-0123";
const with_ = <T>(secret: string | undefined, fn: () => T): T => {
  const before = process.env.SHARE_HMAC_SECRET;
  if (secret === undefined) delete process.env.SHARE_HMAC_SECRET;
  else process.env.SHARE_HMAC_SECRET = secret;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.SHARE_HMAC_SECRET;
    else process.env.SHARE_HMAC_SECRET = before;
  }
};
const withAsync = async <T>(secret: string, fn: () => Promise<T>): Promise<T> => {
  const before = process.env.SHARE_HMAC_SECRET;
  process.env.SHARE_HMAC_SECRET = secret;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.SHARE_HMAC_SECRET;
    else process.env.SHARE_HMAC_SECRET = before;
  }
};

const AT = 1796592274; // Sun Dec 6 2026, 1:24:34 PM PT
const POINT = Date.parse("2026-12-07T14:30:00Z") / 1000; // Mon Dec 7, 6:30 AM PT
const SIG = "5".repeat(88);
const base: Ticket = { ticker: "NVDAx", raw: "717497083", fridayCents: 100000, quoteCents: 100575, at: AT, choice: "keep", txSig: null };
const ticket = (choice: Choice): Ticket => ({ ...base, choice, txSig: choice === "sold" ? SIG : null });

const query = (path: string) => Object.fromEntries(new URL(path, "http://x").searchParams);
const mint = (t: Ticket) => {
  const path = mintTicket(t)!;
  const q = query(path);
  return { path, q, ticket: readTicket(q)!, sig: q.s };
};

const MON_OK: MondayOutcome = { kind: "ok", point: { openedAt: POINT, usdPerRawToken: 150, volumeUsd: 5000, pool: "POOLADDR" } };
const deps = (monday: MondayOutcome, sale: Awaited<ReturnType<Deps["sale"]>> = { kind: "paid", usdcRaw: 1008250000n }): Deps => ({ monday: async () => monday, sale: async () => sale });
const html = pageText;
const plain = (s: string | null | undefined) => (s ?? "").replace(/\u00a0/g, " ");
const text = (s: string) => s.replace(/\s+/g, " ");

const NEVER = /profit|loss|\bfees?\b|\bcosts?\b|wrong|better|worse|(?:was|were|been|the|made|chose) right|correct choice|best choice/i;

test("a ticket signs and verifies, and every field is under the signature", () =>
  with_(SECRET, () => {
    for (const choice of ["keep", "not-sent", "sold"] as const) {
      const m = mint(ticket(choice));
      assert.deepEqual(m.ticket, ticket(choice), "the link reads back to the same ticket");
      assert.equal(verifyTicket(m.ticket, m.sig), true);
    }
    const m = mint(base);
    const tampered: [string, Partial<Ticket>][] = [
      ["name", { ticker: "TSLAx" }],
      ["tokens", { raw: "717497084" }],
      ["Friday amount", { fridayCents: 200000 }],
      ["no Friday amount", { fridayCents: null }],
      ["quote", { quoteCents: 100576 }],
      ["time", { at: AT + 1 }],
      ["choice", { choice: "not-sent" }],
    ];
    for (const [what, change] of tampered) assert.equal(verifyTicket({ ...m.ticket, ...change }, m.sig), false, `a changed ${what} must not verify`);
    const sold = mint(ticket("sold"));
    assert.equal(verifyTicket({ ...sold.ticket, txSig: "6".repeat(88) }, sold.sig), false, "a changed transaction must not verify");
    assert.equal(verifyTicket(m.ticket, `${m.sig.slice(0, 42)}${m.sig.endsWith("A") ? "B" : "A"}`), false);
    assert.equal(verifyTicket(m.ticket, null), false);
  }));

test("a share-card signature never verifies as a ticket, and a ticket never as a share card", () =>
  with_(SECRET, () => {
    const shareLike = signFields("share-card", [base.ticker, base.raw, base.fridayCents ?? "", base.quoteCents, base.at, base.choice, ""])!;
    assert.equal(verifyTicket(base, shareLike), false);
    const t = signTicket(base)!;
    assert.notEqual(t, shareLike);
    assert.equal(signFields("share-card", [base.ticker, base.raw, base.fridayCents ?? "", base.quoteCents, base.at, base.choice, ""]) === t, false);
  }));

test("a ticket without a usable secret is never signed and nothing verifies; no throw", () => {
  for (const secret of [undefined, "", "short"]) {
    with_(secret, () => {
      assert.equal(mintTicket(base), null);
      assert.equal(signTicket(base), null);
      assert.equal(verifyTicket(base, "A".repeat(43)), false);
      assert.equal(samplePath(), null);
    });
  }
});

test("a ticket that is not sane is never signed", () =>
  with_(SECRET, () => {
    for (const bad of [{ raw: "0" }, { raw: "1.5" }, { raw: "" }, { quoteCents: 0 }, { quoteCents: -5 }, { at: 0 }, { fridayCents: 0 }, { choice: "sold" as const }, { txSig: SIG }]) {
      assert.equal(mintTicket({ ...base, ...bad }), null, JSON.stringify(bad));
    }
  }));

test("a link that is not shaped like a ticket reads as nothing", () => {
  assert.equal(readTicket({}), null);
  assert.equal(readTicket({ t: "FAKEx", r: "1", q: "1", at: "1", c: "keep" }), null);
  assert.equal(readTicket({ t: "NVDAx", r: "1", q: "1", at: "1", c: "won" }), null);
  assert.equal(readTicket({ t: "NVDAx", r: "1", q: "1", at: "1", c: "keep", a: "x" }), null);
  assert.equal(readTicket({ t: "NVDAx", r: "1", q: "1", at: "1", c: "sold" }), null, "a sale ticket needs its transaction");
  assert.equal(readTicket({ t: "NVDAx", r: "1", q: "1", at: "1", c: "keep", x: SIG }), null, "and only a sale ticket carries one");
});

test("a pending ticket shows the selling row and when keeping opens, and no keeping figure", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const r = await openReceipt(m.ticket, m.sig, POINT - 1, false, deps(MON_OK));
    assert.equal(r.state, "pending");
    if (r.state !== "pending") return;
    assert.equal(r.selling.figure, "$1,005.75");
    assert.match(plain(r.selling.note), /^Quoted Sun Dec 6, 1:24 PM PT/);
    assert.equal(r.keeping.figure, null);
    assert.equal(plain(`${r.keeping.label} ${r.keeping.note}`), "Keeping: Opens Mon Dec 7, 6:30 AM PT");
    const t = text(html(r));
    assert.match(t, /Keeping: Opens Mon Dec 7, 6:30 AM PT/);
    assert.doesNotMatch(t, /\$1,076|Keeping was worth/);
    assert.doesNotMatch(t, NEVER);
    assert.doesNotMatch(t, /\bsold\b|success/i);
  }));

test("a graded keep ticket: the signed quote next to raw tokens times Monday's price", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const r = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK));
    assert.equal(r.state, "graded");
    if (r.state !== "graded") return;
    assert.equal(r.selling.figure, "$1,005.75");
    assert.equal(r.keeping.figure, "$1,076.25", "7.17497083 tokens at $150");
    assert.equal(r.keeping.note, MONDAY_ROW_LABEL);
    const t = text(html(r));
    assert.match(t, /Selling would have paid.*\$1,005\.75/);
    assert.match(t, /Keeping was worth.*\$1,076\.25.*Mon 6:30 AM PT, on-chain price/);
    assert.match(t, /Friday \$1,000 of NVDAx, quoted Sun Dec 6, 1:24 PM PT/);
    assert.doesNotMatch(t, NEVER);
    assert.doesNotMatch(t, /\bsold\b|success|received/i, "no sale words on a keep ticket");
    assert.match(t, /Data by CoinGecko API · Jupiter · xStocks/);
    assert.match(t, /On-chain data by GeckoTerminal/);
    assert.match(t, /Powered by Jupiter · Sales routed by Metis/);
    assert.match(t, /Not for US persons\./);
    const model = pageModel(r);
    assert.ok(model.kind === "ticket" && model.fine.some((p) => p.link?.href === "https://www.geckoterminal.com/solana/pools/49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6"));
  }));

test("a Not sent ticket reads exactly the Not sent line and shows no USDC received", () =>
  withAsync(SECRET, async () => {
    const m = mint(ticket("not-sent"));
    const r = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK, { kind: "paid", usdcRaw: 5n }));
    assert.equal(r.state, "graded");
    if (r.state !== "graded") return;
    assert.equal(r.selling.note, "Not sent: graded from the Sunday quote, no sale happened");
    assert.equal(r.selling.note, NOT_SENT_LINE);
    const t = text(html(r));
    assert.match(t, /Not sent: graded from the Sunday quote, no sale happened/);
    assert.doesNotMatch(t, /received|\bsold\b|success|USDC received|The sale paid/i);
    assert.doesNotMatch(t, NEVER);
    const pending = text(html(await openReceipt(m.ticket, m.sig, POINT - 5, false, deps(MON_OK))));
    assert.match(pending, /Not sent: graded from the Sunday quote, no sale happened/);
  }));

test("a sold ticket shows the USDC the transaction really paid, not the quote", () =>
  withAsync(SECRET, async () => {
    const m = mint(ticket("sold"));
    const r = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK, { kind: "paid", usdcRaw: 1005750000n }));
    if (r.state !== "graded") throw new Error(r.state);
    assert.equal(r.selling.label, "The sale paid");
    assert.equal(r.selling.figure, "$1,005.75");
    const real = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK, { kind: "paid", usdcRaw: 990123456n }));
    if (real.state !== "graded") throw new Error(real.state);
    assert.equal(real.selling.figure, "$990.12", "the chain's figure, not the $1,005.75 quote");
    assert.doesNotMatch(text(html(real)), NEVER);
    for (const [sale, say] of [
      [{ kind: "missing" }, /couldn't find this transaction/],
      [{ kind: "failed_onchain" }, /transaction failed/],
      [{ kind: "not_a_sale" }, /doesn't show NVDAx paid out in USDC/],
      [{ kind: "unreachable", detail: "x" }, /No transaction data right now/],
    ] as const) {
      const r2 = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK, sale));
      if (r2.state !== "graded") throw new Error(r2.state);
      assert.equal(r2.selling.figure, null);
      assert.match(text(html(r2)), say);
      assert.doesNotMatch(text(html(r2)), /\$1,005\.75/, "no quote stands in for a missing sale");
    }
  }));

test("a sold ticket is read from its transaction: the signer's USDC change, this ticket's tokens leaving, nothing else", async () => {
  const tx = JSON.parse(readFileSync(new URL("./fixtures/sale-tx-nvdax.json", import.meta.url), "utf8"));
  const RAW = 717497083n;
  const SELLER = "Seller1111111111111111111111111111111111111";
  assert.deepEqual(readSale(tx, "NVDAx", { raw: RAW }), { kind: "paid", usdcRaw: 1005750000n });
  assert.deepEqual(readSale(tx, "NVDAx", { raw: RAW, wallet: SELLER }), { kind: "paid", usdcRaw: 1005750000n }, "the ticket's own wallet");
  assert.equal(readSale(tx, "NVDAx", { raw: RAW, wallet: "Other111111111111111111111111111111111111111" }).kind, "not_a_sale", "a transaction by another wallet");
  assert.equal(readSale(tx, "NVDAx", { raw: RAW + 1n }).kind, "paid", "one base unit of rounding");
  assert.equal(readSale(tx, "NVDAx", { raw: RAW - 1n }).kind, "paid");
  assert.equal(readSale(tx, "NVDAx", { raw: RAW + 2n }).kind, "not_a_sale", "more than rounding off the ticket's tokens");
  assert.equal(readSale(tx, "NVDAx", { raw: 100_000_000n }).kind, "not_a_sale", "a sale of a different amount is not this ticket's");
  assert.equal(readSale(tx, "TSLAx", { raw: RAW }).kind, "not_a_sale", "a different name's mint did not leave");
  assert.equal(readSale(null, "NVDAx", { raw: RAW }).kind, "missing");
  assert.equal(readSale({ ...tx, meta: { ...tx.meta, err: { InstructionError: [0, "Custom"] } } }, "NVDAx", { raw: RAW }).kind, "failed_onchain");
  const noStock = { ...tx, meta: { ...tx.meta, postTokenBalances: tx.meta.postTokenBalances.filter((b: { accountIndex: number }) => b.accountIndex !== 3), preTokenBalances: tx.meta.preTokenBalances.filter((b: { accountIndex: number }) => b.accountIndex !== 3) } };
  assert.equal(readSale(noStock, "NVDAx", { raw: RAW }).kind, "not_a_sale");
  const calls: unknown[][] = [];
  assert.deepEqual(await readSaleTx(SIG, "NVDAx", { raw: RAW }, async (method, params) => (calls.push([method, params]), { ok: true, result: tx })), { kind: "paid", usdcRaw: 1005750000n });
  assert.equal(calls[0][0], "getTransaction");
  assert.equal((await readSaleTx(SIG, "NVDAx", { raw: RAW }, async () => ({ ok: true, result: null }))).kind, "missing");
  assert.equal((await readSaleTx(SIG, "NVDAx", { raw: RAW }, async () => ({ ok: false, detail: "429", rateLimited: true }))).kind, "unreachable");
});

test("a sale must have been confirmed at or after the quote; a transaction with no block time cannot be bound", () => {
  const tx = JSON.parse(readFileSync(new URL("./fixtures/sale-tx-nvdax.json", import.meta.url), "utf8"));
  const RAW = 717497083n;
  assert.equal(readSale({ ...tx, blockTime: AT }, "NVDAx", { raw: RAW, notBefore: AT }).kind, "paid", "the same second");
  assert.equal(readSale({ ...tx, blockTime: AT + 90 }, "NVDAx", { raw: RAW, notBefore: AT }).kind, "paid");
  assert.equal(readSale({ ...tx, blockTime: AT - 1 }, "NVDAx", { raw: RAW, notBefore: AT }).kind, "not_a_sale", "a sale from before the quote is another sale");
  assert.equal(readSale({ ...tx, blockTime: null }, "NVDAx", { raw: RAW, notBefore: AT }).kind, "not_a_sale");
  assert.equal(readSale(tx, "NVDAx", { raw: RAW }).kind, "paid", "no bound asked, none applied");
});

test("graded receipts end on a quiet link to the stock, and a changed ticket on one to a price check", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const graded = pageModel(await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK)));
    assert.deepEqual(graded.kind === "ticket" && graded.onward, { text: "See NVDAx now", href: "/NVDAx" });
    const waiting = pageModel(await openReceipt(m.ticket, m.sig, POINT - 60, false, deps(MON_OK)));
    assert.equal(waiting.kind === "ticket" && waiting.onward, null, "the waiting ticket has its own two links");
    const changed = pageModel(await openReceipt({ ...m.ticket, quoteCents: 1 }, m.sig, POINT + 3600, false, deps(MON_OK)));
    assert.deepEqual(changed.kind === "lone" && changed.onward, { text: "Check a price", href: "/replay" });
    assert.match(html(await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK))), /See NVDAx now/);
  }));

test("a clock time and its zone never break across lines, and every state after Keeping: starts with a capital", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    for (const [now, mon] of [[POINT - 1, MON_OK], [POINT + 60, { kind: "not_yet", pool: "P" } as MondayOutcome], [POINT + 3600, { kind: "no_trade", pool: "P" } as MondayOutcome], [POINT + 3600, { kind: "failed", detail: "x", pool: "P" } as MondayOutcome]] as const) {
      const r = await openReceipt(m.ticket, m.sig, now, false, deps(mon));
      if (r.state === "none" || r.state === "changed") throw new Error(r.state);
      assert.match(r.keeping.note ?? "", /^[A-Z]/, JSON.stringify(r.keeping));
      assert.doesNotMatch(r.keeping.note ?? "", /\d:\d\d (AM|PM)|AM PT/, "no breakable space in a clock time");
      assert.doesNotMatch(r.selling.note ?? "", /\d:\d\d (AM|PM)/);
    }
    const none = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps({ kind: "no_trade", pool: "P" }));
    if (none.state === "graded") assert.equal(none.keeping.note, "No trade at 6:30\u00a0AM\u00a0PT");
  }));

test("a sample-basket ticket is titled Sample holdings, a wallet's is Your, and the flag is under the signature", () =>
  withAsync(SECRET, async () => {
    const hold: Ticket = { ...base, fridayCents: null };
    const wallet = mint(hold);
    const basket = mint({ ...hold, sampleBasket: true });
    assert.equal(basket.ticket.sampleBasket, true);
    assert.match(basket.path, /[?&]w=sample\b/);
    assert.equal(wallet.ticket.sampleBasket, undefined);
    assert.notEqual(wallet.sig, basket.sig);
    assert.equal(verifyTicket({ ...basket.ticket, sampleBasket: false }, basket.sig), false, "dropping the flag must not verify");
    assert.equal(verifyTicket({ ...wallet.ticket, sampleBasket: true }, wallet.sig), false, "adding the flag must not verify");
    assert.equal(readTicket({ ...basket.q, w: "mine" }), null);
    const r = await openReceipt(basket.ticket, basket.sig, POINT + 3600, false, deps(MON_OK));
    if (r.state !== "graded") throw new Error(r.state);
    assert.equal(plain(r.title), "Sample holdings: 5 NVDAx, quoted Sun Dec 6, 1:24 PM PT");
    assert.doesNotMatch(r.title, /Your/);
    const own = await openReceipt(wallet.ticket, wallet.sig, POINT + 3600, false, deps(MON_OK));
    if (own.state !== "graded") throw new Error(own.state);
    assert.equal(plain(own.title), "Your NVDAx, quoted Sun Dec 6, 1:24 PM PT");
  }));

test("a ticket still waiting says the link is the receipt, dated from its grading point, with a way back", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const r = await openReceipt(m.ticket, m.sig, POINT - 60, false, deps(MON_OK));
    const model = pageModel(r);
    if (model.kind !== "ticket") throw new Error(model.kind);
    assert.equal(model.keepLink?.line, "Save this link. It becomes your receipt then.");
    assert.deepEqual(model.keepLink?.back, { text: "Back to NVDAx", href: "/NVDAx" });
    assert.match(text(html(r)), /Save this link\./);
    const graded = pageModel(await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK)));
    assert.equal(graded.kind === "ticket" && graded.keepLink, null, "a graded receipt has no save line");
    assert.doesNotMatch(text(html(r)), NEVER);
    const nextWeek = await openReceipt({ ...m.ticket, at: AT + 86400 * 2 }, signTicket({ ...m.ticket, at: AT + 86400 * 2 }), POINT + 86400 * 5, false, deps(MON_OK));
    const nm = pageModel(nextWeek);
    assert.equal(nm.kind === "ticket" && nm.keepLink?.line, "Save this link. It becomes your receipt then.");
  }));

test("the fine print names the 6:30 candle, not the last one, and says keeping is a price, not what a sale would pay", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const t = text(html(await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK))));
    assert.match(t, /the 6:30 one-minute candle on the deepest USDC pool/);
    assert.match(t, /It is a price, not what a sale would pay/);
    assert.doesNotMatch(t, /last candle/);
  }));

test("a candle reply with no later candle is not called no trade", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const late = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps({ kind: "not_yet", pool: "P" }));
    if (late.state !== "graded") throw new Error(late.state);
    assert.equal(late.keeping.note, NO_PRICE);
    assert.equal(late.keeping.retry, true);
    assert.doesNotMatch(text(html(late)), /No trade at/);
    const soon = await openReceipt(m.ticket, m.sig, POINT + 90, false, deps({ kind: "not_yet", pool: "P" }));
    assert.equal(soon.state, "pending");
  }));

test("a changed link opens as This ticket was changed, with no figures", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const edits: Ticket[] = [{ ...m.ticket, quoteCents: 999999 }, { ...m.ticket, raw: "1" }, { ...m.ticket, choice: "not-sent" }];
    for (const edited of edits) {
      const r = await openReceipt(edited, m.sig, POINT + 3600, false, deps(MON_OK));
      assert.equal(r.state, "changed");
      const t = text(html(r));
      assert.match(t, /This ticket was changed/);
      assert.doesNotMatch(t, /\$\d/);
    }
    for (const r of [await openReceipt(null, m.sig, POINT + 3600, false, deps(MON_OK)), await openReceipt(m.ticket, undefined, POINT + 3600, false, deps(MON_OK))]) assert.equal(r.state, "changed");
    assert.match(text(html(await openReceipt(m.ticket, "x".repeat(43), POINT + 3600, false, deps(MON_OK)))), /This ticket was changed/);
  }));

test("with no secret nothing verifies, so no receipt is ever shown", async () => {
  const m = with_(SECRET, () => mint(base));
  const r = await with_(undefined, () => openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK)));
  assert.equal(r.state, "changed");
});

test("no trade at 6:30 AM PT: no keeping figure; GeckoTerminal failing: no price right now, with a retry", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const none = await openReceipt(m.ticket, m.sig, POINT + SETTLING_S + 60, false, deps({ kind: "no_trade", pool: "P" }));
    if (none.state !== "graded") throw new Error(none.state);
    assert.equal(none.keeping.figure, null);
    assert.equal(plain(none.keeping.note), "No trade at 6:30 AM PT");
    assert.equal(none.selling.figure, "$1,005.75", "the selling row still stands");
    const t = text(html(none));
    assert.match(t, /No trade at 6:30 AM PT/);
    assert.doesNotMatch(t, /Keeping was worth/);
    assert.doesNotMatch(t, NEVER);

    const failed = await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps({ kind: "failed", detail: "429", pool: "P" }));
    if (failed.state !== "graded") throw new Error(failed.state);
    assert.equal(failed.keeping.note, NO_PRICE);
    assert.equal(failed.keeping.figure, null);
    assert.equal(failed.keeping.retry, true);
    assert.match(html(failed), /Try again/);
    assert.match(text(html(failed)), /No price right now/);
  }));

test("a candle that has not shown up yet just after 6:30 is not called no trade", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const r = await openReceipt(m.ticket, m.sig, POINT + 90, false, deps({ kind: "no_trade", pool: "P" }));
    assert.equal(r.state, "pending");
    if (r.state === "pending") assert.match(r.keeping.note ?? "", /just passed/);
    assert.doesNotMatch(text(html(r)), /No trade at/);
    assert.equal((await openReceipt(m.ticket, m.sig, POINT + 90, false, deps(MON_OK))).state, "graded", "a candle that is there grades at once");
  }));

test("a receipt never says which choice was right, nor profit, loss, fee or cost", () =>
  withAsync(SECRET, async () => {
    for (const choice of ["keep", "not-sent", "sold"] as const) {
      const m = mint(ticket(choice));
      for (const [now, mon] of [[POINT - 100, MON_OK], [POINT + 3600, MON_OK], [POINT + 3600, { kind: "no_trade", pool: "P" } as MondayOutcome], [POINT + 3600, { kind: "failed", detail: "x", pool: "P" } as MondayOutcome]] as const) {
        const t = text(html(await openReceipt(m.ticket, m.sig, now, false, deps(mon))));
        assert.doesNotMatch(t, NEVER, `${choice} ${now}`);
        if (choice !== "sold") assert.doesNotMatch(t, /\bsold\b|success|\breceived\b/i, `${choice} ${now}`);
      }
    }
  }));

test("the sample ticket is the committed film-log line, labelled a replay", () =>
  withAsync(SECRET, async () => {
    const jsonl = readFileSync(new URL("../../research/sunday-price/captures/film-20261206T212431Z.jsonl", import.meta.url), "utf8").split("\n");
    const line = JSON.parse(jsonl[SAMPLE_FILE.line - 1]);
    assert.equal(line.symbol, SAMPLE_FILE.symbol);
    assert.equal(line.basis, "friday");
    assert.equal(line.size_usd, SAMPLE_FILE.size_usd);
    assert.equal(line.raw_in, SAMPLE_FILE.raw_in);
    assert.equal(line.ok, true);
    assert.equal(line.t_utc, SAMPLE_FILE.t_utc);
    assert.equal(line.t_pt_label, SAMPLE_FILE.t_pt_label);
    assert.equal(Date.parse(line.t_utc) / 1000, SAMPLE_FILE.at);
    assert.equal(line.you_get_back, SAMPLE_FILE.you_get_back);
    assert.equal(line.out_usdc_exact, SAMPLE_FILE.out_usdc_exact);
    assert.equal(Math.round(line.you_get_back * 100), SAMPLE_FILE.quote_cents);
    assert.equal(SAMPLE_FILE.quote_cents, 100575);
    assert.equal(sampleTicket().raw, "717497083");

    const q = query(samplePath()!);
    const t = readTicket(q)!;
    assert.equal(isSample(t), true);
    assert.equal(isSample({ ...t, quoteCents: t.quoteCents + 1 }), false);
    const graded = await openReceipt(t, q.s, POINT + 3600, isSample(t), deps(MON_OK));
    if (graded.state !== "graded") throw new Error(graded.state);
    assert.equal(graded.title, SAMPLE_TITLE);
    assert.equal(SAMPLE_TITLE, "Replay: a $1,000 Sunday Dec 6 quote, graded against Monday Dec 7");
    const pageText = text(html(graded));
    assert.match(pageText, /Replay: a \$1,000 Sunday Dec 6 quote, graded against Monday Dec 7/);
    assert.match(pageText, /\$1,005\.75/);
    assert.match(pageText, /Not sent: graded from the Sunday quote, no sale happened/);
    const live = await openReceipt(t, q.s, POINT + 3600, false, deps(MON_OK));
    if (live.state !== "graded") throw new Error(live.state);
    assert.notEqual(live.title, SAMPLE_TITLE, "the replay label is only for the sample");
  }));

test("the first screen of a receipt has three text blocks: the title, the selling row, the keeping row", () =>
  withAsync(SECRET, async () => {
    const m = mint(base);
    const model = pageModel(await openReceipt(m.ticket, m.sig, POINT + 3600, false, deps(MON_OK)));
    assert.equal(model.kind, "ticket");
    if (model.kind !== "ticket") return;
    assert.equal([model.title, model.selling, model.keeping].length, 3);
    assert.equal(model.credits.includes("Powered by Jupiter · Sales routed by Metis"), true);
    const sold = mint(ticket("sold"));
    const soldModel = pageModel(await openReceipt(sold.ticket, sold.sig, POINT + 3600, false, deps(MON_OK)));
    assert.equal(soldModel.kind === "ticket" && soldModel.credits.some((c) => /Jupiter/.test(c) && c.startsWith("Powered")), false, "no Jupiter data shows on a sale read from the chain");
  }));
