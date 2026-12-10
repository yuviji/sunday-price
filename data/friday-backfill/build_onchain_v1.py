#!/usr/bin/env python3
"""Write onchain-reference.v1.json, the one file the card renderer reads for Friday, from the adopted files.

Inputs (read only): reference.json, verification.json, raw/*__gt-ohlcv-minute-nofill.*, raw/*__gt-ohlcv-minute-pool*.*,
raw/*__gt-pools.json, raw/*-xstock__cg-market-chart-range.json. Nothing is fetched and no price is made up.
`pass` comes from capture.py's own rule (research/sunday-price/capture.py, evaluate_onchain and check_saved_candles).

    python3 data/friday-backfill/build_onchain_v1.py           # rewrite the file
    python3 data/friday-backfill/build_onchain_v1.py --check   # exit 1 if the committed file is stale
"""
import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parent.parent / "research" / "sunday-price"))
import capture  # noqa: E402  (stdlib only; shares the rule with the Sunday capture)

OUT = HERE / "onchain-reference.v1.json"
DAY = date(2026, 12, 4)
SECOND_POOL = {"NVDAx": "pool2", "SPYx": "pool2", "CRCLx": "pool2", "TSLAx": "pool3", "QQQx": "pool2", "AAPLx": "pool2"}
CG_ID = {symbol: cg_id for symbol, (cg_id, _) in capture.TOKENS.items()}
PT = capture.PT


def load(name):
    if name.startswith("raw/") and not (HERE / name).is_file():
        sys.exit(f"{name} is gone: raw CoinGecko and GeckoTerminal responses are deleted within 24 hours of a fetch (CoinGecko's hackathon rule), so this cannot re-run; the committed onchain-reference.v1.json is the record")
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def stamp_pt(unix):
    return datetime.fromtimestamp(unix, timezone.utc).astimezone(PT).isoformat()


def pool_from_url(name):
    return (HERE / "raw" / name).read_text(encoding="utf-8").split("/pools/")[1].split("/")[0]


def second_source(symbol, primary, verified):
    """The second pool's last traded minute that closes by the bell, as verify.py found it. A caveat, not a gate."""
    tag, bell = SECOND_POOL[symbol], int(capture.bell_pt(DAY).timestamp())
    candles = sorted(load(f"raw/{symbol}__gt-ohlcv-minute-{tag}.json")["data"]["attributes"]["ohlcv_list"])
    traded = [c for c in candles if c[0] + 60 <= bell and c[5] > 0]
    last = traded[-1]
    if last[4] != verified["second_pool_close_raw"] or last[5] != verified["second_pool_volume_usd"]:
        raise SystemExit(f"{symbol}: second pool candle does not match verification.json")
    start = stamp_pt(last[0])
    mult = primary["multiplier_used"]
    return {
        "kind": "geckoterminal_pool", "pool": pool_from_url(f"{symbol}__gt-ohlcv-minute-{tag}.url"),
        "close_usd": last[4], "unit": "raw", "start_pt": start,
        "end_pt": stamp_pt(last[0] + 60), "same_minute": start == primary["candle_open_pt"],
        "inside_5_minute_window": last[0] >= bell - 300, "volume_usd": last[5],
        "diff_vs_primary_pct": (last[4] / mult - primary["price_usd_per_ui_share"]) / primary["price_usd_per_ui_share"] * 100,
        "source": f"raw/{symbol}__gt-ohlcv-minute-{tag}.json",
        "role": "Quality caveat only. The adopted rule does not need a second source, or one in the same minute."}


def ticker(symbol, row, verified):
    reason, opened = capture.evaluate_onchain(row, DAY)
    if not reason:
        reason, _ = capture.check_saved_candles(HERE / "reference.json", symbol, row, opened, DAY)
    pools = load(f"raw/{symbol}__gt-pools.json")["data"]
    pool = next((p for p in pools if p["attributes"]["address"] == row.get("pool")), None)
    start = datetime.fromisoformat(row["candle_open_pt"]) if row.get("candle_open_pt") else None
    cg = next(p[1] for p in load(f"raw/{CG_ID[symbol]}__cg-market-chart-range.json")["prices"]
              if p[0] == int(capture.bell_pt(DAY).timestamp()) * 1000)
    second = second_source(symbol, row, verified)
    return {
        "ticker": symbol, "mint": capture.TOKENS[symbol][1],
        "pool": {"address": row.get("pool"), "dex": pool and pool["relationships"]["dex"]["data"]["id"],
                 "name": pool and pool["attributes"]["name"],
                 "reserve_in_usd_sat": pool and capture.num(pool["attributes"]["reserve_in_usd"]),
                 "source": f"raw/{symbol}__gt-pools.json (deepest reserve_in_usd, fetched Sat Dec 5 about 3:00 PM PT)"},
        "candle": {"start_pt": start and start.isoformat(), "end_pt": start and (start + timedelta(minutes=1)).isoformat(),
                   "start_utc": row.get("candle_open_utc"), "open": row.get("open"), "high": row.get("high"),
                   "low": row.get("low"), "close_usd_per_raw_token": row.get("close"), "volume_usd": row.get("volume_usd"),
                   "forward_filled": False, "source": f"raw/{symbol}__gt-ohlcv-minute-nofill.json"},
        "scaled_ui_amount": {"multiplier_used": row.get("multiplier_used"),
                             "effective_utc": row.get("multiplier_effective_utc"),
                             "source": "Solana RPC getAccountInfo, read at 1:36 PM PT Dec 4; every change date is before "
                                       "the bell. Only the multiplier comes from that run, never a price."},
        "price_usd_per_ui_share": row.get("price_usd_per_ui_share"),
        "shares_for_100": {"ui_amount": verified["shares_ui_for_100"], "raw_token_amount": verified["raw_token_amount"]},
        "second_source": second,
        "agreement_pct": abs(second["diff_vs_primary_pct"]),
        "coingecko_cross_check": {"price_usd": cg, "stamp_utc": "2026-12-04T21:00:00Z", "granularity": "hourly",
                                  "diff_vs_ui_pct": verified["coingecko_diff_vs_ui_pct"],
                                  "source": f"raw/{CG_ID[symbol]}__cg-market-chart-range.json"},
        "pass": reason is None, "reason": reason}


def build():
    reference, verification = load("reference.json"), load("verification.json")
    return {
        "schema": "onchain-reference/v1", "label": capture.ONCHAIN_LABEL, "close_date": DAY.isoformat(),
        "bell_pt": capture.bell_pt(DAY).isoformat(), "rule": capture.ONCHAIN_RULE,
        "adopted": "Option (a): the onchain rule built by data/friday-backfill.",
        "time_basis": "candle start_pt (the minute the trade happened in), never a fetch time",
        "second_source_policy": "Not required. A name whose deepest-pool candle passes is accepted even when the second "
                                "pool last traded in another minute (SPYx, CRCLx, TSLAx, AAPLx). Diffs are caveats.",
        "deep_pick": capture.DEEP_PICK, "thin_pick": None,
        "thin_pick_note": "Chosen on Sunday from capture.py depth_ranking and film.py rerank, not from this file.",
        "credit": capture.CREDIT, "onchain_credit": capture.GT_CREDIT,
        "derived_from": ["data/friday-backfill/reference.json", "data/friday-backfill/verification.json",
                         "data/friday-backfill/raw/"],
        "generated_by": "data/friday-backfill/build_onchain_v1.py",
        "tickers": {s: ticker(s, reference.get(s), verification[s]) for s in capture.TOKENS}}


def main():
    text = json.dumps(build(), indent=2, ensure_ascii=False) + "\n"
    if "--check" in sys.argv:
        stale = not OUT.is_file() or OUT.read_text(encoding="utf-8") != text
        print(f"{OUT.name} is {'STALE, rebuild it' if stale else 'up to date'}")
        return int(stale)
    OUT.write_text(text, encoding="utf-8")
    data = json.loads(text)
    for s, t in data["tickers"].items():
        print(f"{s:6} {'PASS' if t['pass'] else 'FAIL'} {t['candle']['start_pt']} ${t['price_usd_per_ui_share']} "
              f"second pool {t['second_source']['start_pt'][11:16]} same_minute={t['second_source']['same_minute']}")
    print(f"Wrote {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
