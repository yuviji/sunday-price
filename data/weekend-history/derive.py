#!/usr/bin/env python3
"""Derive weekends.v1.json from the raw archive only (no network).

Per ticker per weekend: Friday (repo Friday rule), Sunday (last trade at or before 12:59 PM PT), Monday
6:30 AM PT candle close and the last trade before 6:30. Each point carries a second-pool and a
CoinGecko-hour cross-check. Prices are GeckoTerminal USD per raw token, never filled in.
Usage: python3 -I derive.py
"""
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import sys
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
V1 = os.path.join(REPO, "data", "friday-backfill", "onchain-reference.v1.json")
MANIFEST = os.path.join(HERE, "manifest.json")
OUT = os.path.join(HERE, "weekends.v1.json")
PT = ZoneInfo("America/Los_Angeles")
UTC = dt.timezone.utc
TICKERS = ["NVDAx", "SPYx", "CRCLx", "TSLAx", "QQQx", "AAPLx"]
DISAGREE_PCT = 1.0
CG_MAX_GAP_S = 45 * 60
EDGE_DIFFS = []

UNIT = ("USD per raw token, as GeckoTerminal reports it (1-minute candle close, currency=usd, token=base). "
        "This is not a per-share price: per share = raw price / the mint's scaledUiAmount multiplier, and we know "
        "the multiplier only as of Fri Dec 4 2026 (data/friday-backfill/onchain-reference.v1.json). The ratio of two "
        "prices inside one weekend is the same per raw token and per share, unless the multiplier changed inside that "
        "weekend; see multiplier_change_in_window.")
RULES = {
    "friday": "Last traded 1-minute candle on the deep pool that opens 12:55 through 12:59 PM PT Friday (so it closes "
              "at or before 1:00 PM PT). None in that window: null, shown as 'Last close unavailable'. Never filled.",
    "sunday": "Last traded 1-minute candle on the deep pool that opens at or before 12:59 PM PT Sunday (it can be "
              "earlier in the weekend: the minute is in traded_pt). Searched back to Fri 12:00 PM PT only.",
    "monday_0630": "Close of the deep pool's candle that opens at 6:30 AM PT Monday. No trade in that minute: null "
                   "('No trade at 6:30 AM PT'). It is the token's price, not the stock's open.",
    "monday_last_before_0630": "Last traded deep-pool candle that opens before 6:30 AM PT Monday.",
    "second_pool_cross_check": "Last traded candle on the v1 file's cross-check pool that opens at or before the "
                               "point's minute (minutes_before_point says how stale). Flagged when it differs by more "
                               "than 1%.",
    "coingecko_cross_check": "CoinGecko keyless market_chart/range hourly points. nearest = the point nearest the "
                             "candle's close (within 45 min); bracket = the hourly points just before and just after "
                             "it. Flagged when the price sits more than 1% outside the bracket (outside_bracket_pct; "
                             "a price between two hourly prints does not disagree with them, which matters in fast "
                             "hours like Mon Nov 23 6-7 AM PT). With no point on one side, flagged when more than 1% "
                             "from the nearest point. "
                             "CoinGecko's price may be per share while GeckoTerminal's is per raw token, so up to the "
                             "multiplier (at most 0.75%, SPYx) of any difference can be unit, not market.",
}
LABELS = {
    "friday": "Friday · 1:00 PM PT · on-chain price",
    "sunday": "Sunday · 1:00 PM PT · on-chain price",
    "monday_0630": "Monday · 6:30 AM PT · on-chain price",
    "replay": "Replay · on-chain prices, not a sale",
    "source_line": "Prices: GeckoTerminal by CoinGecko, one-minute candles.",
}


def pt_ts(day, hh, mm):
    return int(dt.datetime(day.year, day.month, day.day, hh, mm, tzinfo=PT).timestamp())


def pt_iso(ts):
    return dt.datetime.fromtimestamp(ts, PT).isoformat()


def utc_iso(ts):
    return dt.datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_verified(rel, entry):
    path = os.path.join(HERE, rel)
    with gzip.open(path, "rb") as g:
        body = g.read()
    if hashlib.sha256(body).hexdigest() != entry["sha256_raw"]:
        sys.exit(f"sha256 mismatch: {rel}")
    return body


def load_pool(man, key, mint):
    """Merged candles {ts: (row, rel)} for one ticker/role/weekend, the pagination outcome, and the oldest ts."""
    pag = man["pagination"].get(key)
    if pag is None:
        return None, "not_fetched", None
    rows = {}
    for rel in pag["pages"]:
        entry = man["files"][rel]
        if entry["http_status"] != 200:
            continue
        doc = json.loads(read_verified(rel, entry))
        meta = doc.get("meta", {})
        if meta.get("base", {}).get("address") != mint or meta.get("quote", {}).get("symbol") != "USDC":
            sys.exit(f"{rel}: base/quote is not {mint}/USDC: {meta}")
        # before_timestamp is inclusive, so the candle at it also appears inside the next page. GeckoTerminal
        # reports that edge copy with a different open/high/low; close and volume must match. Keep the inner copy.
        for r in doc["data"]["attributes"]["ohlcv_list"]:
            edge = r[0] == entry["before_timestamp"]
            if r[0] in rows:
                old, _, old_edge = rows[r[0]]
                if old == r:
                    continue
                if (old[4], old[5]) != (r[4], r[5]):
                    sys.exit(f"{rel}: candle {r[0]} close/volume differ between pages: {old} vs {r}")
                EDGE_DIFFS.append(r[0])
                if old_edge and not edge:
                    rows[r[0]] = (r, rel, edge)
                continue
            rows[r[0]] = (r, rel, edge)
    oldest = min(rows) if rows else None
    return rows, pag["outcome"], oldest


def last_trade(rows, lo, hi):
    """Latest candle with volume > 0 whose open is in [lo, hi]."""
    c = [ts for ts, (r, *_) in rows.items() if lo <= ts <= hi and r[5] > 0]
    return max(c) if c else None


def point(rows, ts):
    r, rel, _ = rows[ts]
    return {
        "traded_pt": pt_iso(ts),
        "traded_utc": utc_iso(ts),
        "close_usd_per_raw_token": r[4],
        "volume_usd": r[5],
        "source": rel,
    }


def second_check(rows2, ts, price):
    if rows2 is None:
        return None
    t2 = last_trade(rows2, -1, ts)
    if t2 is None:
        return {"close_usd_per_raw_token": None,
                "note": "no cross-check pool trade in the archive at or before this minute (the pool may not exist yet)"}
    r, rel, _ = rows2[t2]
    diff = 100 * (r[4] / price - 1)
    return {"traded_pt": pt_iso(t2), "close_usd_per_raw_token": r[4], "volume_usd": r[5],
            "minutes_before_point": (ts - t2) // 60, "same_minute": t2 == ts, "diff_pct": diff,
            "disagrees_over_1pct": abs(diff) > DISAGREE_PCT, "source": rel}


def cg_check(cg, ts, price):
    if not cg:
        return None
    close_ms = (ts + 60) * 1000
    nearest = min(cg, key=lambda p: abs(p[0] - close_ms))
    if abs(nearest[0] - close_ms) > CG_MAX_GAP_S * 1000:
        return {"price_usd": None, "note": "no CoinGecko point within 45 minutes"}
    before = [p for p in cg if p[0] <= close_ms]
    after = [p for p in cg if p[0] >= close_ms]
    lo, hi = (before[-1] if before else None), (after[0] if after else None)
    diff = 100 * (nearest[1] / price - 1)
    out = {"nearest_utc": utc_iso(nearest[0] // 1000), "price_usd": nearest[1], "diff_pct": diff,
           "bracket": [[utc_iso(p[0] // 1000), p[1]] if p else None for p in (lo, hi)]}
    if lo and hi and abs(hi[0] - lo[0]) <= 2 * CG_MAX_GAP_S * 1000:
        low, high = min(lo[1], hi[1]), max(lo[1], hi[1])
        beyond = 0.0 if low <= price <= high else 100 * ((low if price < low else high) / price - 1)
        out.update(inside_bracket=beyond == 0.0, outside_bracket_pct=beyond)
        out["disagrees_over_1pct"] = abs(beyond) > DISAGREE_PCT
    else:
        out.update(inside_bracket=None, outside_bracket_pct=None)
        out["disagrees_over_1pct"] = abs(diff) > DISAGREE_PCT
    return out


def load_coingecko(man, ticker):
    pts = {}
    for rel, e in sorted(man["files"].items()):
        if e.get("ticker") == ticker and e.get("source") == "coingecko" and e["http_status"] == 200:
            for p in json.loads(read_verified(rel, e))["prices"]:
                pts[p[0]] = p
    return [pts[k] for k in sorted(pts)]


def derive_weekend(man, t, src, friday, cg, change_utc):
    mint = src["mint"]
    fk = friday.isoformat()
    sun, mon = friday + dt.timedelta(days=2), friday + dt.timedelta(days=3)
    start, end = pt_ts(friday, 12, 0), pt_ts(mon, 7, 0)
    deep, outcome, oldest = load_pool(man, f"{t}/deep/{fk}", mint)
    rows2, outcome2, _ = load_pool(man, f"{t}/second/{fk}", mint)
    pag = man["pagination"].get(f"{t}/deep/{fk}", {})
    w = {"friday": fk, "window_pt": [pt_iso(start), pt_iso(end)], "deep_pool_archive": outcome,
         "second_pool_archive": outcome2}
    if change_utc:
        cts = int(dt.datetime.fromisoformat(change_utc.replace("Z", "+00:00")).timestamp())
        w["multiplier_change_in_window"] = True if start <= cts <= end else "unknown"
    else:
        w["multiplier_change_in_window"] = "unknown"
    if outcome not in ("ok", "ok_data_ends"):
        w["status"] = "refused" if outcome == "refused" else "not_archived"
        w["note"] = pag.get("error_body") or outcome
        for k in ("friday_point", "sunday_point", "monday_0630_point", "monday_last_before_0630_point"):
            w[k] = None
        return w
    covered_from = start if outcome == "ok" else oldest
    fetched_to = int(dt.datetime.fromisoformat(pag["window_end_utc"].replace("Z", "+00:00")).timestamp())

    def make(name, ts, why_null):
        if ts is None:
            w[name] = None
            w[name + "_null_reason"] = why_null
            return None
        p = point(deep, ts)
        p["second_pool"] = second_check(rows2, ts, p["close_usd_per_raw_token"])
        p["coingecko_hour"] = cg_check(cg, ts, p["close_usd_per_raw_token"])
        w[name] = p
        return p

    def in_archive(lo):
        return covered_from is not None and lo >= covered_from

    f_lo, f_hi = pt_ts(friday, 12, 55), pt_ts(friday, 12, 59)
    fri = make("friday_point", last_trade(deep, f_lo, f_hi) if in_archive(f_lo) else None,
               "no trade in a deep-pool candle opening 12:55-12:59 PM PT" if in_archive(f_lo)
               else "archive does not reach Friday 12:55 PM PT")
    s_hi = pt_ts(sun, 12, 59)
    make("sunday_point", last_trade(deep, start, s_hi) if fetched_to >= s_hi + 60 else None,
         "no deep-pool trade from Fri 12:00 PM PT to Sun 12:59 PM PT" if fetched_to >= s_hi + 60
         else "Sunday 12:59 PM PT had not happened when the archive was fetched")
    m630 = pt_ts(mon, 6, 30)
    yet = fetched_to >= m630 + 60
    make("monday_0630_point", m630 if yet and m630 in deep and deep[m630][0][5] > 0 else None,
         "No trade at 6:30 AM PT" if yet else "Monday 6:30 AM PT had not happened when the archive was fetched")
    make("monday_last_before_0630_point", last_trade(deep, start, m630 - 60) if yet else None,
         "no deep-pool trade from Fri 12:00 PM PT to Mon 6:29 AM PT" if yet
         else "Monday 6:30 AM PT had not happened when the archive was fetched")
    if fri:
        base = fri["close_usd_per_raw_token"]
        for k in ("sunday_point", "monday_0630_point", "monday_last_before_0630_point"):
            if w.get(k):
                w[k]["ratio_vs_friday"] = w[k]["close_usd_per_raw_token"] / base
    w["status"] = "ok" if fri else "no_friday_trade"
    flags = []
    for k in ("friday_point", "sunday_point", "monday_0630_point", "monday_last_before_0630_point"):
        p = w.get(k)
        if not p:
            continue
        for src_name in ("second_pool", "coingecko_hour"):
            c = p.get(src_name)
            if c and c.get("disagrees_over_1pct"):
                pct = c.get("outside_bracket_pct")
                flags.append(f"{k}: {src_name} " + (f"{pct:+.2f}% outside the hourly bracket" if pct is not None
                                                     else f"{c['diff_pct']:+.2f}%"))
    if w["multiplier_change_in_window"] is True:
        flags.append(f"multiplier changed inside this weekend ({change_utc}); ratios across it include the step")
    w["flags"] = flags
    return w


def main():
    v1 = json.loads(Path(V1).read_text())
    man = json.loads(Path(MANIFEST).read_text())
    for k in ("credit", "onchain_credit"):
        if man[k] != v1[k]:
            sys.exit(f"manifest {k} differs from the v1 file")
    fridays = sorted({dt.date.fromisoformat(k.split("/")[2]) for k in man["pagination"]})
    out = {
        "schema": "weekend-history/v1",
        "generated_by": "data/weekend-history/derive.py (reads only data/weekend-history/; no network)",
        "archive_manifest_sha256": hashlib.sha256(Path(MANIFEST).read_bytes()).hexdigest(),
        "archive_runs": man["runs"],
        "unit": UNIT,
        "rules": RULES,
        "labels": LABELS,
        "credit": v1["credit"],
        "onchain_credit": v1["onchain_credit"],
        "sources": {
            "onchain": "GeckoTerminal public API /networks/solana/pools/{pool}/ohlcv/minute (keyless)",
            "coingecko": "CoinGecko public API /coins/{id}/market_chart/range (keyless, hourly)",
            "pools": "data/friday-backfill/onchain-reference.v1.json (deep pool = pool.address, cross-check = second_source.pool)",
        },
        "not_a_sale": "These are on-chain prices. The pools are Raydium CLMM and there is no keyless depth history, so "
                      "nothing here says what selling would have returned.",
        "tickers": {},
    }
    summary = {"ok": 0, "no_friday_trade": 0, "refused": 0, "not_archived": 0}
    all_flags = []
    for t in TICKERS:
        row = v1["tickers"][t]
        src = {"mint": row["mint"]}
        cg = load_coingecko(man, t)
        change = row["scaled_ui_amount"].get("effective_utc")
        weekends = [derive_weekend(man, t, src, f, cg, change) for f in fridays]
        for w in weekends:
            summary[w["status"]] += 1
            all_flags += [f"{t} {w['friday']} {x}" for x in w.get("flags", [])]
        out["tickers"][t] = {
            "mint": row["mint"],
            "deep_pool": row["pool"]["address"],
            "second_pool": (row.get("second_source") or {}).get("pool"),
            "coingecko_id": sorted({e["coin_id"] for e in man["files"].values()
                                    if e.get("ticker") == t and e.get("source") == "coingecko"}),
            "multiplier_as_of_2026_12_04": row["scaled_ui_amount"]["multiplier_used"],
            "multiplier_last_change_utc": change,
            "multiplier_note": "Only today's multiplier and its last change time are known (the mint stores current "
                               "and next only). Earlier steps need transaction history. A weekend containing the "
                               "known change is flagged; any other weekend is 'unknown', not 'no change'.",
            "weekends": weekends,
        }
    out["summary"] = {"ticker_weekends": summary, "flags": all_flags,
                      "page_edge_candles_with_other_open_high_low": len(EDGE_DIFFS)}
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(json.dumps(out["summary"], indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
