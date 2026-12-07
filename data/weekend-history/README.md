# Weekend history archive

On-chain and CoinGecko prices for the six xStocks (NVDAx, SPYx, CRCLx, TSLAx, QQQx, AAPLx) over every weekend from Fri Jun 12 to Fri Dec 4 2026, from Friday 12:00 PM PT to Monday 7:00 AM PT. The weekend replay in `research/scope-v2.md` (scope B) reads from this archive.

Data by CoinGecko API · Jupiter · xStocks
On-chain data by GeckoTerminal

## Why it exists

GeckoTerminal's keyless OHLCV only serves the last 180 days and returns 401 for anything older (`research/scope-v2-feasibility.md` §2). The cutoff moves forward one day per day. A recorded probe (`fetch.py --steps probe`, recorded in `manifest.json` `window_probes`) ran Sun Dec 6 2026 from 2:35:48 to 2:36:32 PM PT on the NVDAx deep pool, one request every 6 hours of `before_timestamp`: everything up to Sat Jun 6 12:00 PM PT returned 401, and everything from Sat Jun 6 6:00 PM PT on returned 200. The Jun 5 weekend's Friday is already gone, and the Jun 12 Friday drops out in about five days. The Analyst key (#19) may not arrive. This archive fetched every weekend while the window still held it, keyless, and kept the derived points, so the replay depends on neither the window nor a key.

## Raw responses are deleted within 24 hours

CoinGecko's hackathon rules say stored API data is cleared every 24 hours, and all of it is deleted after the winners are announced. GeckoTerminal is CoinGecko's on-chain API, so its responses count too. The raw CoinGecko and GeckoTerminal responses were removed from the tree on Sun Dec 6 2026 (about 6 PM PT, within 24 hours of the 2:03 PM PT fetch). Only derived numbers stay: `weekends.v1.json` and `manifest.json` (each file's URL, fetch time, HTTP status, sha256 and byte count, but no body). The six Solana RPC mint reads under `raw/<TICKER>/solana-rpc/` are not CoinGecko data and stay.

From now on, `raw/<TICKER>/geckoterminal/`, `raw/<TICKER>/coingecko/` and `raw/_window-probe/` are gitignored. After a fetch, run `derive.py`, then `python3 -I ../purge_raw.py --all`. `python3 -I ../purge_raw.py` alone deletes anything saved more than 24 hours ago, and `--check` fails if git tracks a raw file. The removed files are still in git history; purging history needs Yuvraj's approval by name.

## What is here

| File | What |
| --- | --- |
| `fetch.py` | Network step. Stdlib Python, no key. Resumable: a page already saved with HTTP 200 is read from disk. |
| `raw/<TICKER>/geckoterminal/<role>-<pool>/<friday>/before-<unix>.json.gz` | Not committed; deleted within 24 hours. GeckoTerminal 1-minute OHLCV pages, gzipped. `role` is `deep` (the deepest USDC pool) or `second` (the cross-check pool), both taken from `data/friday-backfill/onchain-reference.v1.json`. |
| `raw/<TICKER>/coingecko/<id>_<from>_<to>.json.gz` | Not committed; deleted within 24 hours. CoinGecko `coins/{id}/market_chart/range` responses in 85-day chunks, short enough to come back hourly. |
| `raw/<TICKER>/solana-rpc/getAccountInfo-<mint>-<time>.json.gz` | Committed. The mint account from the public Solana RPC (`jsonParsed`), for its `scaledUiAmountConfig`: current multiplier, the one before it, and when that step took effect. |
| `raw/_window-probe/<time>/before-<unix>.json.gz` | Not committed; deleted within 24 hours. The 180-day cutoff probe responses. |
| `manifest.json` | For every raw file, kept or deleted: URL, `fetched_at_utc`, HTTP status, every attempt, sha256 and byte count of the raw (ungzipped) body, candle or point count, and first and last candle time. Also the pagination outcome per ticker, pool and weekend, the run start and end times, the window probes, and the `credit` / `onchain_credit` pair from the v1 file. |
| `derive.py` | Offline step. Reads only this folder (plus the v1 file for pools and credits) and writes `weekends.v1.json`. Stops if any sha256 differs, or if raw files are missing, so it re-runs only within 24 hours of a full fetch. Deterministic: two runs give the same bytes. |
| `weekends.v1.json` | Friday, Sunday and Monday points per ticker per weekend, each with its second-pool and CoinGecko cross-check and flags. |
| `test_derive.py` | Tests (below). |

## Commands

```sh
cd data/weekend-history
python3 -I fetch.py                 # about 22 minutes for everything, about 595 calls
python3 -I fetch.py --steps multipliers,probe   # only the mint reads and the cutoff probe, about 1 minute
python3 -I derive.py                # no network; needs the raw files, so run it right after fetch.py
python3 -I ../purge_raw.py --all    # then delete the raw CoinGecko and GeckoTerminal files
python3 -I test_derive.py
```

`fetch.py --tickers NVDAx,AAPLx --fridays 2026-11-20 --no-coingecko` limits a run. `--steps` picks any of `archive` (pool pages and CoinGecko), `multipliers` and `probe`; the default runs all three. GeckoTerminal calls are spaced at least 2.2 s apart, CoinGecko calls 6.5 s and Solana RPC calls 1.5 s. A 429, a 5xx or a network error waits 30, 60, 120, then 240 s and retries. A 400, 401, 403 or 404 is saved and logged as `refused`, and that pool-weekend stops without failing the run. Pages go backwards from the window end with `before_timestamp` (inclusive) and `limit=1000`, and stop once a page reaches Friday 12:00 PM PT or GeckoTerminal has nothing older.

## The run

- Test run: Sun Dec 6 2026, 2:03:09 to 2:03:23 PM PT (NVDAx Nov 20 weekend only, 7 calls). The full run reused these pages.
- Full run: Sun Dec 6 2026, **2:03:33 to 2:24:34 PM PT** (22:03:33Z to 22:24:34Z).
- Totals: 549 GeckoTerminal pages and 18 CoinGecko chunks, all HTTP 200 on the first try. No 429s, no refusals.
- Follow-up runs, Sun Dec 6 2026 at 2:35:40 PM PT, after a review: `--steps archive --tickers SPYx --fridays 2026-06-12 --no-coingecko` (no network call: it re-read the two saved pages and rewrote that key's outcome from the old `no_progress` to `ok_data_ends`), then `--steps multipliers,probe` (6 RPC reads, all 200; 21 probe calls, 2:35:48 to 2:36:32 PM PT: 7 returned 401, 14 returned 200).
- The Dec 4 weekend is partial: it was fetched up to the run time (Sunday 2:08 PM PT for NVDAx to 2:24 PM PT for AAPLx), so it has Friday and Sunday but no Monday yet.

## Points (`weekends.v1.json`)

Unit: **USD per raw token**, as GeckoTerminal reports it (`currency=usd&token=base`; every page's base token is checked against the mint and its quote against USDC). It is not a per-share price. Per share = raw price / the mint's scaledUiAmount multiplier. `close_usd_per_share` is given only where the multiplier in force is known (see Multiplier below). The ratio of two prices inside one weekend is the same per raw token and per share unless the multiplier changed inside that weekend.

- **Friday:** the last traded 1-minute candle on the deep pool that opens 12:55 to 12:59 PM PT (so it closes at or before 1:00 PM PT). If there is none, the point is `null`, with the reason in `friday_point_null_reason` (the rule text, for example `no trade in a deep-pool candle opening 12:55-12:59 PM PT`); the UI shows `Last close unavailable`. It is never filled in.
- **Sunday:** the last traded deep-pool candle opening at or before 12:59 PM PT Sunday, searched back to Friday 12:00 PM PT (the rule in `research/scope-v2.md`). Each point carries its traded minute, `minutes_before_anchor` (from the candle's close to 1:00 PM PT Sunday) and its own `label`. Only a candle opening 12:55 to 12:59 PM PT, the Friday rule's window, gets `Sunday · 1:00 PM PT · on-chain price`. Any other point is labelled with the minute it traded, for example `Sunday · last trade 5:11 AM PT · on-chain price` (with the weekday when it traded on Saturday). More than 60 minutes before the anchor sets `stale: true` and adds a flag. Nothing is dropped or filled.
- **Monday 6:30:** the close of the deep-pool candle opening at 6:30 AM PT, or `null` (`No trade at 6:30 AM PT`). This is the token's price, not the stock's open. Also recorded: the last trade before 6:30, labelled with its own minute (`Monday · last trade 6:29 AM PT · on-chain price`), anchored at 6:30 AM PT, stale past 60 minutes.
- Every point also has `traded_line` (`Traded 12:52 PM PT`). `ratio_vs_friday` appears only when the Friday point exists, and `ratio_vs_friday_per_share` only when both points have a per-share price.
- **Second pool:** the cross-check pool's last trade at or before the same minute. It counts as a check only inside a 5-minute window (`inside_5_minute_window`: it opens at most 4 minutes before the point, as in the v1 file); then it has `diff_pct` and is flagged over 1%. An older candle is recorded with its minute but is no check: `disagrees_over_1pct` is `null`, with no `diff_pct`.
- **CoinGecko hour:** the hourly point nearest the candle's close, plus the hourly points just before and after it. It is flagged when the price sits more than 1% outside that bracket. A price between two hourly prints does not disagree with them, which matters in fast hours such as Mon Nov 23, 6 to 7 AM PT. The comparison is against the raw-token price. `summary.coingecko_unit_evidence` backs that for the mints with a known multiplier above 1: the median CoinGecko difference on Friday and Sunday points is +0.01% vs raw and +0.29% vs per share for NVDAx (2 points), −0.02% vs +0.33% for QQQx (19), and +0.03% vs +0.41% for AAPLx (8). SPYx sits between the two (−0.40% vs +0.35%, 11 points), so it does not settle it.
- **`friday_cross_checks_pass`** per weekend: `false` when any Friday cross-check disagrees by more than 1%, `true` when at least one check ran and none disagrees, `null` with no Friday point or no check. Only AAPLx Sep 25 is `false` (CoinGecko −1.03% outside the bracket, while the second pool agrees to −0.0008%), so a picker that filters on `status == "ok"` must also read this field.
- Labels: `Friday · 1:00 PM PT · on-chain price`, `Sunday · 1:00 PM PT · on-chain price` (in-window Sundays only), `Monday · 6:30 AM PT · on-chain price`, per-point last-trade labels, the replay label `Replay · on-chain prices, not a sale`, and the source line `Prices: GeckoTerminal by CoinGecko, one-minute candles.`

### Multiplier

The mint's `scaledUiAmountConfig` (archived from the public Solana RPC on Sun Dec 6, 2:35 PM PT) holds the current multiplier, the one before it and when the step took effect. All six current values and step times equal the v1 file's. From that:

- **CRCLx and TSLAx:** multiplier 1, newMultiplier 1, effective timestamp 0: never stepped, so 1.0 for every weekend (`multiplier_change_in_window: false`).
- **Known for weekends after the last step** (`false`, with `multiplier_in_window`): NVDAx Dec 4 (1.00282); SPYx Nov 6 to Dec 4 (1.00747); QQQx Sep 25 to Dec 4 (1.00346); AAPLx Nov 13 to Dec 4 (1.00380).
- **Step inside the weekend** (`true`, with `multiplier_step`): SPYx Oct 30 weekend, Sat Oct 31 6:45 AM PT, 1.005732 → 1.007474 (+0.173%); QQQx Sep 18 weekend, Sat Sep 19 4:00 PM PT, 1.002725 → 1.003456 (+0.073%). Points after the step have a per-share price; raw-token ratios across the step include it.
- **Unknown** before the last step: NVDAx 25 weekends, SPYx 20, QQQx 14, AAPLx 22. The previous multiplier is stored, but not when it began, so these stay `unknown`, not "no change".

## Coverage

156 ticker-weekends: **136 have a Friday price**, **20 have no Friday trade** in the window, and **0 were refused**. One Friday (AAPLx Sep 25) fails a cross-check and is marked "CG −1.03%". "no 6:30" means no deep-pool trade in the 6:30 AM PT minute. "Mon pending" means Monday Dec 7 had not happened at fetch time.

| Weekend (Fri) | NVDAx | SPYx | CRCLx | TSLAx | QQQx | AAPLx |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-06-12 | ok | ok, no 6:30 | ok | ok | ok | no Fri trade |
| 2026-06-19 | ok | ok | ok | ok | ok | no Fri trade |
| 2026-06-26 | ok | ok | ok | ok | ok | ok |
| 2026-07-03 | no Fri trade | ok | no Fri trade | no Fri trade | ok | no Fri trade |
| 2026-07-10 | ok | no Fri trade, no 6:30 | ok | ok | no Fri trade | no Fri trade |
| 2026-07-17 | ok | ok, no 6:30 | ok | ok | ok | ok |
| 2026-07-24 | ok | ok, no 6:30 | ok | ok | ok | no Fri trade, no 6:30 |
| 2026-07-31 | ok | ok | ok | ok | ok | ok |
| 2026-08-07 | ok | ok, no 6:30 | ok | ok | ok, no 6:30 | ok, no 6:30 |
| 2026-08-14 | ok | ok | ok | ok | ok | ok, no 6:30 |
| 2026-08-21 | ok | ok, no 6:30 | ok | ok | ok | ok |
| 2026-08-28 | ok | ok, no 6:30 | ok | ok | no Fri trade | no Fri trade |
| 2026-09-04 | ok | no Fri trade | ok | ok | ok | ok |
| 2026-09-11 | ok | ok | ok | ok | ok, no 6:30 | ok |
| 2026-09-18 | ok | ok | ok | ok | ok | ok |
| 2026-09-25 | ok | ok | ok | ok | no Fri trade, no 6:30 | ok, CG −1.03% |
| 2026-10-02 | ok | ok | ok | ok | ok | no Fri trade |
| 2026-10-09 | ok | ok, no 6:30 | ok | ok | no Fri trade | ok |
| 2026-10-16 | ok | ok, no 6:30 | ok | ok | ok | ok |
| 2026-10-23 | ok | ok | ok | ok | no Fri trade | ok |
| 2026-10-30 | ok | ok, no 6:30 | ok | ok | ok | no Fri trade, no 6:30 |
| 2026-11-06 | ok | ok, no 6:30 | ok | ok | ok | ok |
| 2026-11-13 | ok | ok | ok | ok | ok | ok |
| 2026-11-20 | ok | ok | ok | ok | ok | ok |
| 2026-11-27 | ok | ok | no Fri trade | ok | no Fri trade | ok |
| 2026-12-04 | ok, Mon pending | ok, Mon pending | ok, Mon pending | ok, Mon pending | ok, Mon pending | ok, Mon pending |

By ticker, Friday prices: NVDAx 25 of 26, SPYx 24, CRCLx 24, TSLAx 25, QQQx 20, AAPLx 18. Mondays with no 6:30 trade: SPYx 11, QQQx 3, AAPLx 4, others 0.

### Cross-check results

- **Stale points:** 86 of 156 Sunday points traded 12:55 to 12:59 PM PT and carry the 1:00 PM label; the other 70 carry their own minute. 8 Sunday points are stale (over 60 minutes before 1:00 PM PT): SPYx Jul 10 weekend at Sun 5:11 AM (468 min), SPYx Jul 3 at 6:55 AM (364), AAPLx Jun 19 at 10:00 AM (179), QQQx Jul 17 at 11:08 AM (111), NVDAx Jul 10 at 11:32 AM (87), TSLAx Jul 17 at 11:36 AM (83), NVDAx Jul 24 at 11:49 AM (70) and TSLAx Jul 10 at 11:56 AM (63). 3 Monday last-before-6:30 points are stale: SPYx Jul 3 weekend at 3:01 AM (208 min), SPYx Jul 24 at 5:13 AM (76) and SPYx Jun 26 at 5:15 AM (74).
- **Second pool:** 574 points. 398 have a cross-check candle inside the 5-minute window, none of which differs by more than 1%. 131 have only an older candle (no check) and 45 have none. Checked points and largest differences by ticker: NVDAx 94 (0.59%), SPYx 86 (0.72%), CRCLx 77 (0.83%), TSLAx 69 (0.76%), QQQx 31 (0.97%), AAPLx 41 (0.95%). The AAPLx cross-check pool `ApniV…AZT` was created Sep 11 2026 (06:20Z) and the SPYx one `4pCZ…hRw` on Jun 15 2026 (12:47Z), so the 45 with no candle are 43 earlier AAPLx points plus the SPYx Jun 12 Friday and Sunday.
- **CoinGecko hour:** 12 points sit more than 1% outside the hourly bracket. Nine are Monday pre-market minutes, when the price moves fastest between hourly prints. In CRCLx Nov 23 and NVDAx Nov 9 both pools agree with each other within 0.7% while CoinGecko differs. The 12: NVDAx Nov 6 weekend Mon 6:30 +1.72% and Mon 6:29 +1.53%; SPYx Nov 27 Sunday −1.08%; CRCLx Jul 3 Mon 6:29 +1.17%, Sep 18 Mon 6:30 −2.02%, Oct 9 Mon 6:30 +1.89%, Nov 20 Mon 6:30 −2.38% and Mon 6:29 −4.52%; QQQx Nov 20 Mon 6:29 −1.22%; AAPLx Sep 11 Sunday −1.20%, Sep 25 Friday −1.03%, Oct 2 Mon 6:30 +1.02%. The full list is in `weekends.v1.json` `summary.flags`.
- **Multiplier steps inside a weekend:** SPYx Oct 30 (+0.173%) and QQQx Sep 18 (+0.073%), flagged (see Multiplier).
- `summary.flags` holds all 25 flags: 11 stale points, 12 CoinGecko, 2 multiplier steps.
- **Page edges:** because `before_timestamp` is inclusive, each page boundary candle comes back twice. GeckoTerminal gives the edge copy a different open/high/low (215 cases), but its close and volume always match (`derive.py` stops if they don't). `derive.py` keeps the inner copy, and only closes are used.

## Tests

`python3 -I test_derive.py` has 26 tests. Without the raw files, 23 run and 3 skip with `raw purged per CoinGecko 24h rule; derive re-runs only within 24 h of a fetch`: the two "nothing invented" checks against raw pages and the independent re-pick. On Sun Dec 6, just before the raw files were deleted, all 26 passed and `derive.py` rebuilt `weekends.v1.json` byte for byte. The tests check:

- NVDAx and AAPLx Friday, Sunday, Monday 6:30 and last-before-6:30 points equal `research/scope-v2-feasibility/weekends-*.json` for all 25 weekends: the same minute and exact float equality. No mismatches.
- The Friday Dec 4 point for all six equals the adopted reference in `onchain-reference.v1.json` (minute, close and volume).
- The Huang weekend (NVDAx, Fri Nov 20): Friday $125.60 (12:59), Sunday $133.58 (12:59), Monday 6:30 $163.26, +22.22% Sunday to Monday, $1,000 → $1,063.55 and $1,299.91. CoinGecko shows $125.99 and $133.28, and its Monday bracket is $154.31 to $167.16 with the 6:30 price inside it. All as stated in `research/scope-v2.md` and the feasibility doc.
- (Needs raw.) An independent minimal re-pick of every Friday, Sunday, Monday 6:30 and last-before-6:30 point for all 156 ticker-weekends, straight from the raw pages, equals `weekends.v1.json`, including nulls, `minutes_before_anchor` and `stale`. A one-cent change to one point makes it fail (checked once by hand).
- Labels: a `1:00 PM PT` label only on a candle opening 12:55 to 12:59 on that day; every other Sunday and last-before-6:30 label contains its own traded minute; every stale point is flagged (SPYx Jul 10 weekend: `Sunday · last trade 5:11 AM PT · on-chain price`).
- Second-pool checks outside 5 minutes are `null`, never "agrees"; `friday_cross_checks_pass` follows the checks, and AAPLx Sep 25 is `false`.
- Multiplier: the archived mint reads equal the v1 file; the Dec 4 Friday per-share prices equal v1's `price_usd_per_ui_share` exactly for all six; a per-share price appears only where the multiplier is known. The window probe files are in the manifest, and no pagination outcome reads `no_progress`.
- Nothing is invented: an empty window gives no point; NVDAx Jul 3 is null; (needs raw) every null Friday has no traded candle from 12:55 to 12:59 in the raw pages, and every point equals a raw candle with volume > 0.
- Every sha256, byte count and candle count matches for the raw files on disk; every raw file on disk is in the manifest; only CoinGecko and GeckoTerminal files are missing; git tracks no raw file except the Solana RPC mint reads; the credit strings equal the v1 file's; `weekends.v1.json` was derived from this exact manifest.

## Size

Committed: `manifest.json` 0.67 MB, `weekends.v1.json` 0.95 MB and the six mint reads. The full run saved 594 gzipped raw files (18.2 MB, 57.9 MB unpacked); the 588 CoinGecko and GeckoTerminal ones were deleted on Dec 6.

## Known gaps

- **Prices, not sales.** Every deep pool is a Raydium CLMM, and there is no keyless history of pool depth (feasibility §3). This archive cannot say what selling would have returned on a past weekend. The replay must say `Replay · on-chain prices, not a sale`.
- **Multiplier history.** The mint stores only its current multiplier, the previous one and the last step time. Weekends before that step for NVDAx, SPYx, QQQx and AAPLx stay `unknown`. Their per-share price needs transaction history.
- **Before Jun 12.** The Jun 5 weekend's Friday was already refused (401) when this ran (see the probe above). Anything earlier needs the Analyst plan and, before May 1 2026, a different pool (the NVDAx deep pool did not exist yet).
- **Dec 4 weekend** stops at the fetch time. `derive.py` needs every raw page, so adding its Monday means a full `fetch.py` run (about 22 minutes) after Mon Dec 7, 7:00 AM PT, then `derive.py`, then `purge_raw.py --all`. That only works while GeckoTerminal still serves the Jun 12 weekend (about Dec 11); after that a full re-run would lose it, and `weekends.v1.json` stays as it is.
- Holidays and half days (Jun 19, Jul 3, Sep 7, Nov 27) are not marked here. Label them from the market calendar, not from this data.
