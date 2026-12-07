import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { MIN_SECRET_CHARS, canSign, signFields, verifyFields } from "../src/lib/sign.ts";
import { figureCents, signShare, verifyShare } from "../src/lib/share-sign.ts";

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

test("sign and verify round trip, base64url, deterministic", () =>
  with_(SECRET, () => {
    const fields = ["NVDAx", "1000.00", 101188, 1796591940];
    const token = signFields("share-card", fields)!;
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(signFields("share-card", fields), token);
    assert.equal(verifyFields("share-card", fields, token), true);
    assert.equal(verifyFields("share-card", ["NVDAx", "1000.00", "101188", "1796591940"], token), true, "numbers and their strings are the same field");
    assert.equal(canSign(), true);
  }));

test("any changed field, the purpose or the token fails; fields cannot run into each other", () =>
  with_(SECRET, () => {
    const fields = ["NVDAx", "1000.00", 101188, 1796591940];
    const token = signFields("share-card", fields)!;
    const tampered: (string | number)[][] = [
      ["SPYx", "1000.00", 101188, 1796591940],
      ["NVDAx", "1000.01", 101188, 1796591940],
      ["NVDAx", "1000.00", 101189, 1796591940],
      ["NVDAx", "1000.00", 101188, 1796591941],
      ["NVDAx", "1000.00", 101188],
      ["NVDAx", "1000.00", 101188, 1796591940, ""],
      ["NVDAx1000.00", 101188, 1796591940],
    ];
    for (const f of tampered) assert.equal(verifyFields("share-card", f, token), false, JSON.stringify(f));
    assert.equal(verifyFields("monday-receipt", fields, token), false, "another purpose");
    assert.equal(verifyFields("share-card", ["a", "b,c"], signFields("share-card", ["a,b", "c"])), false);
    const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    for (const bad of [flipped, token.slice(1), token + "A", "", null, undefined, "!".repeat(43)]) assert.equal(verifyFields("share-card", fields, bad), false, String(bad));
  }));

test("wrong secret fails", () => {
  const fields = ["NVDAx", "1000.00", 101188, 1796591940];
  const token = with_(SECRET, () => signFields("share-card", fields))!;
  assert.equal(with_("another-secret-another-secret-another-1", () => verifyFields("share-card", fields, token)), false);
});

test("missing, empty or short secret: signing is null, verifying is false, nothing throws", () => {
  const fields = ["NVDAx", "1000.00", 101188, 1796591940];
  const token = with_(SECRET, () => signFields("share-card", fields));
  for (const s of [undefined, "", "short", "x".repeat(MIN_SECRET_CHARS - 1)]) {
    with_(s, () => {
      assert.equal(signFields("share-card", fields), null);
      assert.equal(verifyFields("share-card", fields, token), false);
      assert.equal(canSign(), false);
      assert.equal(signShare("NVDAx", 1000, 1011.88, 1796591940), null);
    });
  }
  assert.equal(with_("x".repeat(MIN_SECRET_CHARS), () => signFields("share-card", fields) !== null), true);
});

test("share signature: name, amount, cents and at; the figure is the page's own rounding", () =>
  with_(SECRET, () => {
    const at = 1796591940;
    const sig = signShare("NVDAx", 1000, 1011.88, at)!;
    assert.deepEqual([sig.at, sig.f], [at, 101188]);
    assert.equal(verifyShare("NVDAx", 1000, "101188", at, sig.s), 101188);
    assert.equal(verifyShare("NVDAx", 1000, "101189", at, sig.s), null, "one cent");
    assert.equal(verifyShare("NVDAx", 1000.01, "101188", at, sig.s), null, "amount");
    assert.equal(verifyShare("NVDAx", 1000, "101188", at + 1, sig.s), null, "at");
    assert.equal(verifyShare("TSLAx", 1000, "101188", at, sig.s), null, "name");
    assert.equal(verifyShare("NVDAx", 1000, null, at, sig.s), null);
    assert.equal(verifyShare("NVDAx", 1000, "101188", at, null), null);
    assert.equal(figureCents(1011.88), 101188);
    assert.equal(figureCents(1011.885), 101189, "half a cent rounds up, as Intl does on the page");
    assert.equal(figureCents(1_000_000.5), 100000050);
    assert.equal(signShare("NVDAx", 1000, 0, at), null);
    assert.equal(signShare("NVDAx", 1000, 1, null), null);
  }));

test("no route signs a client-supplied figure: only getAnswer, the decide page's holdings quote and the committed sample sign, and no route reads f or s", () => {
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}${e.name}`;
      if (e.isDirectory()) walk(`${p}/`);
      else if (/\.(ts|tsx)$/.test(e.name)) files.push(p);
    }
  };
  walk(root);
  const callers = files.filter((f) => /\b(sign(Share|Fields|Ticket)|mintTicket)\(/.test(readFileSync(f, "utf8")) && !/lib\/(sign|share-sign|ticket)\.ts$/.test(f));
  assert.deepEqual(callers.map((f) => f.slice(root.length)).sort(), ["lib/answer.ts", "lib/holdings.ts", "lib/receipt-sample.ts"]);
  const holdings = readFileSync(`${root}lib/holdings.ts`, "utf8");
  assert.match(holdings, /quoteCents: figureCents\(h\.quote\.outUsdc\)/, "the decide page's tickets carry the page's own Jupiter quote");
  assert.match(readFileSync(`${root}lib/answer.ts`, "utf8"), /quoteCents: figureCents\(quote\.outUsdc\)/, "so does /[ticker]'s");
  const answer = readFileSync(`${root}lib/answer.ts`, "utf8");
  assert.match(answer, /signShare\(ticker, amount, quote\.outUsdc, atOf\(quote\.quotedAt\)\)/, "the figure is the server's own Jupiter quote");
  for (const f of files.filter((f) => f.includes("/api/"))) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /signShare|signFields|signTicket|mintTicket|get\("(f|s|q|figure|cents)"\)/, f);
  }
});

test("canonical base64url only: the spare bits of the last character must be zero", () =>
  with_(SECRET, () => {
    const fields = ["NVDAx", "1000.00", 101188, 1796591940];
    const token = signFields("share-card", fields)!;
    const stem = token.slice(0, -1);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const accepted = [...alphabet].filter((c) => verifyFields("share-card", fields, stem + c));
    assert.deepEqual(accepted, [token.slice(-1)], "exactly one spelling of the MAC verifies");
    const t = token.slice(-1);
    const alias = alphabet[alphabet.indexOf(t) ^ 1];
    for (const c of ["s", "t", "u", "v"]) if (c !== t) assert.equal(verifyFields("share-card", fields, stem + c), false, c);
    assert.equal(verifyFields("share-card", fields, stem + alias), false);
  }));

test("in production a missing or short secret warns once, without any value", () => {
  const warns: string[] = [];
  const warn = console.warn;
  const env = process.env.VERCEL_ENV;
  console.warn = (m: string) => void warns.push(String(m));
  try {
    process.env.VERCEL_ENV = "production";
    with_("short-secret-value", () => {
      signFields("share-card", ["a"]);
      verifyFields("share-card", ["a"], "x");
    });
    with_(undefined, () => signFields("share-card", ["a"]));
    assert.equal(warns.length, 1, "once");
    assert.match(warns[0], /SHARE_HMAC_SECRET is missing or shorter than 32/);
    assert.doesNotMatch(warns[0], /short-secret-value/);
  } finally {
    console.warn = warn;
    if (env === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = env;
  }
});
