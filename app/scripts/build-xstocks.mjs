// Every xStock CoinGecko lists in its xStocks category that has a Solana mint: id, symbol, name, mint.
// Writes src/data/xstocks.v1.json. Two keyless CoinGecko calls; re-run when xStocks adds names.
//   node scripts/build-xstocks.mjs
import { writeFileSync } from "node:fs";

const CG = "https://api.coingecko.com/api/v3";
const get = async (path) => {
  const res = await fetch(`${CG}${path}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
};

const members = [];
for (let page = 1; page < 5; page++) {
  const rows = await get(`/coins/markets?vs_currency=usd&category=xstocks-ecosystem&per_page=250&page=${page}`);
  members.push(...rows);
  if (rows.length < 250) break;
}
const list = await get("/coins/list?include_platform=true");
const byId = new Map(list.map((c) => [c.id, c]));
const tokens = members
  .map((m) => ({ id: m.id, symbol: byId.get(m.id)?.symbol ?? m.symbol, name: m.name, mint: byId.get(m.id)?.platforms?.solana ?? "" }))
  .filter((t) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(t.mint))
  .map((t) => ({ ...t, symbol: t.symbol.replace(/x$/i, "").toUpperCase() + "x" }))
  .sort((a, b) => a.symbol.localeCompare(b.symbol));

const out = {
  schema: "xstocks/v1",
  source: "CoinGecko /coins/markets?category=xstocks-ecosystem and /coins/list?include_platform=true (platforms.solana)",
  fetchedAt: new Date().toISOString(),
  categoryMembers: members.length,
  tokens,
};
writeFileSync(new URL("../src/data/xstocks.v1.json", import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${tokens.length} of ${members.length} category members have a Solana mint`);
