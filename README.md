# Sunday Price

Tokenized stocks like NVDAx trade on Solana all weekend while Wall Street is shut. Sunday Price shows what your tokens would really sell for right now, next to what they were worth at Friday's close, and after Monday's open it shows whether selling or keeping came out ahead.

**Live:** [sunday-price.vercel.app](https://sunday-price.vercel.app)

<p align="center"><img src="docs/demo.gif" width="100%" alt="The Sunday Price home page: Wall Street is closed, and a ticket says what $1,000 of NVDAx bought at the Dec 4 price sells for right now. The ticket flips to show how the number was made (the Dec 4 price a share, the tokens it bought, the Jupiter quote time, the route and the deepest pool), flips back, switches to TSLAx, then opens Weekends and picks the Nov 20 weekend, when $1,000 of NVDAx was worth $1,300 at Monday's open."></p>

## What it does

1. **Today.** Pick one of six xStocks (NVDAx, SPYx, CRCLx, TSLAx, QQQx, AAPLx) and a Friday amount. The ticket shows what the tokens that amount bought at Friday's on-chain price would sell for this minute, from a live Jupiter quote. Flip it to see how the number was made.
2. **Keep till Monday.** Save the live quote in a signed link. Opened after Monday's open, it sets the quote next to Monday's 6:30 AM PT price, so you see which choice won.
3. **Weekends.** Replay 26 past weekends (Jun 12 to Dec 4, 2026) for each stock at any amount, and count how often selling on Sunday beat waiting for Monday.
4. **Stocks.** All 107 tokenized stocks on Solana that CoinGecko tracks, with price and the money in their pools, and for each one what a sale pays at $100 up to $100,000.
5. **Wallet.** Paste any Solana address to see what each of the six stocks in it sells for. Choosing to sell builds Jupiter's real mainnet transaction and shows it decoded, stamped "Not sent". The app never signs or sends anything.

## How CoinGecko API is used

Every price that is not a live sale quote comes from CoinGecko. On-chain data comes through the public GeckoTerminal API (`https://api.geckoterminal.com/api/v2`); the same paths exist under `/onchain` on CoinGecko's keyed API.

In the live app (server side, cached for 15 seconds to 2 minutes):

| Endpoint | What it drives |
| --- | --- |
| `/coins/markets?vs_currency=usd&ids=<six coin ids>&precision=full` | CoinGecko's current price per share, shown as a check on the sale quote; token names, images and market value on the Wallet page |
| `/coins/markets?vs_currency=usd&category=xstocks-ecosystem&per_page=250&precision=full` | Prices on the Stocks list |
| `/networks/solana/tokens/multi/<mints>` | "In its pools" on the Stocks list (all of a token's Solana pools together) |
| `/networks/solana/tokens/<mint>/pools` | The pools table on a stock's page |
| `/networks/solana/pools/multi/<pool addresses>` | The pool a sale goes into and the money it holds, on the back of the Today ticket |
| `/networks/solana/pools/<pool>/ohlcv/minute?aggregate=1` | Monday's 6:30 AM PT price on a Keep till Monday receipt |
| `/networks/solana/tokens/<mint>` | Starting price for a stock page's $100 sale, only when Jupiter's price API does not answer |

In the data scripts under `data/` (run ahead of time; only derived numbers are committed):

| Endpoint | What it makes |
| --- | --- |
| `/networks/solana/pools/<pool>/ohlcv/minute?aggregate=1` | Friday's price (the last traded minute at or before 1:00 PM PT in the deepest USDC pool), and the Friday, Sunday 1:00 PM PT and Monday 6:30 AM PT points for every replayed weekend |
| `/networks/solana/tokens/<mint>/pools` | Which pool is deepest |
| `/coins/<id>/market_chart/range` | An hourly cross-check on every weekend point |
| `/coins/markets?category=xstocks-ecosystem` and `/coins/list?include_platform=true` | The list of 107 tokenized stocks and their Solana mints |

It works keyless. With `COINGECKO_API_KEY` set, CoinGecko calls go to the Pro API (`pro-api.coingecko.com`), or the Demo API when `COINGECKO_API_PLAN=demo`.

## How Solana is used

- **Prices are Solana trades.** Every Friday, Sunday and Monday figure is the price of a real swap in a Solana pool, read from 1-minute candles.
- **Live sale quotes.** Jupiter's `/swap/v1/quote` (USDC out, 0.5% slippage) prices the exact token count, so the figure includes the pool's fee and the price impact of your own sale.
- **Wallet reads over RPC.** `getTokenAccountsByOwner` (Token-2022) reads a pasted address. Each xStock's share multiplier is read with `getAccountInfo` and `getMultipleAccounts`, so counts match what a wallet shows. Nothing connects to your wallet.
- **A Solana Action.** `/actions.json` and `/api/actions/sell` return Jupiter's real unsigned mainnet sale transaction (`/swap/v1/swap`) with a minimum the sale must pay or fail. `/api/tx` decodes it for the page, resolving lookup tables with `getMultipleAccounts`.
- **Mainnet, read only.** No program is deployed, nothing is signed or sent, and no funds move through the app.

## Data sources

- [CoinGecko API](https://www.coingecko.com/en/api): prices a share, token names and images, and the list of tokenized stocks (endpoints in the CoinGecko section above).
- [GeckoTerminal](https://www.geckoterminal.com), CoinGecko's on-chain DEX data (the same data the CoinGecko `/onchain` endpoints serve): pools, the money in them, and the 1-minute trade candles behind every Friday, Sunday and Monday price.
- [Jupiter](https://jup.ag): live sale quotes (`/swap/v1/quote`), the unsigned sale transaction (`/swap/v1/swap`), and a starting price to size a stock page's sales (`/price/v3`). A data check script, `data/friday-backfill/verify.py`, uses the same quote.
- [Solana RPC](https://solana.com/docs/rpc) (the public mainnet endpoint, or your own through `SOLANA_RPC_URL`): wallet balances, each xStock's share multiplier, and lookup tables for the decoded sale. The weekend data script reads the multipliers the same way.
- [Pyth Network](https://pyth.network) Hermes API: the US stock market session clock (open or closed) for the Today ticket. It is never used as a price.
- [xStocks](https://xstocks.fi): the tokenized stocks themselves. Its public assets API is called only by the research capture script, `research/sunday-price/capture.py`, not by the app.

## Screenshots

<p align="center"><img src="docs/today-1440.png" width="100%" alt="Desktop, the Today page: a headline says when Wall Street opens next, and a ticket reads $1,000 of NVDAx sells for a live dollar figure right now. Its stub says the same tokens were worth $1,000 at the Dec 4 price, and the difference."></p>

<p align="center"><img src="docs/ticket-back-390.png" width="45%" alt="Phone, the back of the Today ticket, NVDAx, $1,000 on Dec 4: the price a share at 1:00 PM PT on Dec 4, the NVDAx it bought, when Jupiter quoted the sale, the route, the money in the deepest pool, Share and Keep till Monday buttons, and how much you are up or down, with the live figure."> <img src="docs/replay-390.png" width="45%" alt="Phone, the Weekends page: $1,000 of NVDAx on Friday, Dec 4 was $933 at Monday's open, down 6.7% by Monday, above a strip of 26 weekends from June to December with arrows for earlier and later weekends."></p>

## Run locally

You need Node 22.18 or newer. No keys are needed.

```sh
git clone https://github.com/yuviji/sunday-price.git && cd sunday-price/app
cp .env.example .env.local
npm ci
npm test
npm run build
npm run dev    # http://localhost:3000
```

`app/.env.example` lists these variables, all optional:

- `COINGECKO_API_KEY`: your CoinGecko key. Unset, the public API is used.
- `COINGECKO_API_PLAN`: set to `demo` for a Demo key. Unset, a key is treated as Pro.
- `SOLANA_RPC_URL`: your Solana RPC. Unset, the public mainnet RPC is used.
- `SHARE_HMAC_SECRET`: 32 or more random characters that sign share and Keep till Monday links. Unset, shares carry no figure and receipts are off.

`npm test` runs offline: network calls are blocked and recorded replies stand in. It reads the reference data in `data/` (the Friday reference and weekend archive, with the Python scripts that built them) and the constants in `research/sunday-price/capture.py`.

## Built for Long Tail

Built from scratch during Long Tail, which opened on Dec 1, 2026. The repo's history starts on Dec 4, 2026 at 4:54 AM PT with `research/sunday-price/capture.py`, the research script that captured xStock quotes; it stays in the repo because the tests check against it. The app's first commit is Dec 5, 2026 at 9:01 PM PT. The commit history is the real development history.

## Status

Works now, on live mainnet data: the Today ticket, Keep till Monday receipts, the weekend replay and record, the Stocks list and stock pages, wallet reads, and the decoded "Not sent" sale.

Limits:

- A quote is not a sale. It is what Jupiter would pay at that moment; a real sale can differ.
- The Friday reference is one recorded Friday, Dec 4, 2026, stored in the repo. It is not yet refreshed each week, and the replay ends with that weekend.
- The replay shows on-chain prices, not what a sale would have paid then.
- The public GeckoTerminal API allows about 30 calls a minute. The app batches pool lookups, remembers each pool for a minute and backs off for 30 seconds after a refusal, so a busy minute can show a pool as unavailable.
- Keyless 1-minute candles only reach back 180 days, so a fresh run of the data scripts cannot refetch the oldest weekends. The derived files are committed.
- Wallet reads cover the six stocks, not all 107. xStocks are not offered to US persons.

Built with help from AI coding tools; all code reviewed by the author. Illustrations were generated with AI image tools.

## License

MIT. See [LICENSE](LICENSE).
