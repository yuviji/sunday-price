#!/usr/bin/env python3
"""Derive weekends.v1.json from the raw archive only (no network).

Raw CoinGecko and GeckoTerminal responses are deleted within 24 hours of a fetch (CoinGecko's hackathon rule;
see README), so this re-runs only within 24 hours of a full fetch.py run. Without them it stops; the committed
weekends.v1.json is the record.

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
import statistics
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
LABEL_WINDOW_MIN = 4     # a candle opening 12:55-12:59 closes within 4 minutes of 1:00 PM: the Friday rule's window
STALE_MIN = 60
SECOND_POOL_WINDOW_MIN = 4
POINTS = ("friday_point", "sunday_point", "monday_0630_point", "monday_last_before_0630_point")  # v1's inside_5_minute_window: the cross-check candle opens at most 4 minutes earlier
EDGE_DIFFS = []

UNIT = ("USD per raw token, as GeckoTerminal reports it (1-minute candle close, currency=usd, token=base). "
        "This is not a per-share price: per share = raw price / the mint's scaledUiAmount multiplier. The mint stores "
        "only its current multiplier, the one before it and the time of that last step (archived from the Solana "
        "RPC), so close_usd_per_share is given only where the multiplier in force is known: from the last step on, "
        "or always for a mint whose multiplier was never changed. The ratio of two prices inside one weekend is the "
        "same per raw token and per share unless the multiplier changed inside that weekend; see "
        "multiplier_change_in_window.")
RULES = {
    "friday": "Last traded 1-minute candle on the deep pool that opens 12:55 through 12:59 PM PT Friday (so it closes "
              "at or before 1:00 PM PT). None in that window: null, with the reason in friday_point_null_reason; the "
              "UI shows 'Last close unavailable'. Never filled.",
    "sunday": "Last traded 1-minute candle on the deep pool that opens at or before 12:59 PM PT Sunday, searched back "
              "to Fri 12:00 PM PT. It can be hours earlier: minutes_before_anchor counts from the candle's close to "
              "1:00 PM PT Sunday. Only a candle opening 12:55-12:59 PM PT (the Friday rule's window) carries the "
              "'1:00 PM PT' label; any other carries its own minute ('Sunday · last trade 5:11 AM PT · on-chain "
              "price'). More than 60 minutes before the anchor: stale true and a flag.",
    "monday_0630": "Close of the deep pool's candle that opens at 6:30 AM PT Monday. No trade in that minute: null "
                   "('No trade at 6:30 AM PT'). It is the token's price, not the stock's open.",
    "monday_last_before_0630": "Last traded deep-pool candle that opens before 6:30 AM PT Monday, labelled with its "
                               "own minute; anchor 6:30 AM PT, stale past 60 minutes as for Sunday.",
    "second_pool_cross_check": "Last traded candle on the v1 file's cross-check pool that opens at or before the "
                               "point's minute. It is a check only when it opens at most 4 minutes earlier "
                               "(inside_5_minute_window, as in the v1 file); then it is flagged when it differs by "
                               "more than 1%. An older candle is no check: disagrees_over_1pct is null.",
    "coingecko_cross_check": "CoinGecko keyless market_chart/range hourly points. nearest = the point nearest the "
                             "candle's close (within 45 min); bracket = the hourly points just before and just after "
                             "it. Flagged when the price sits more than 1% outside the bracket (outside_bracket_pct; "
                             "a price between two hourly prints does not disagree with them, which matters in fast "
                             "hours like Mon Nov 23 6-7 AM PT). With no point on one side, flagged when more than 1% "
                             "from the nearest point. "
                             "Compared with the raw-token price: summary.coingecko_unit_evidence shows CoinGecko's "
                             "hourly prices sit closer to GeckoTerminal's raw-token price than to the per-share price "
                             "for the mints with a known multiplier.",
    "friday_cross_checks_pass": "false when any Friday cross-check disagrees by more than 1%; true when at least one "
                                "check ran and none disagrees; null when there is no Friday point or no check ran.",
}
LABELS = {
    "friday": "Friday · 1:00 PM PT · on-chain price",
    "sunday_in_window": "Sunday · 1:00 PM PT · on-chain price",
    "sunday_otherwise": "Sunday · last trade <h:mm AM/PM> PT · on-chain price (each point's own label field)",
    "monday_0630": "Monday · 6:30 AM PT · on-chain price",
    "monday_last_before_0630": "Monday · last trade <h:mm AM/PM> PT · on-chain price (each point's own label field)",
    "replay": "Replay · on-chain prices, not a sale",
    "source_line": "Prices: GeckoTerminal by CoinGecko, one-minute candles.",
}


def pt_ts(day, hh, mm):
    return int(dt.datetime(day.year, day.month, day.day, hh, mm, tzinfo=PT).timestamp())


def pt_iso(ts):
    return dt.datetime.fromtimestamp(ts, PT).isoformat()


def utc_iso(ts):
    return dt.datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


RAW_PURGED = ("raw purged per CoinGecko 24h rule; derive re-runs only within 24 h of a fetch "
              "(python3 -I fetch.py, then derive.py, then python3 -I ../purge_raw.py --all)")


def missing_raw(man):
    """Manifest files with a saved body that are not on disk (the CoinGecko and GeckoTerminal ones get purged)."""
    return [rel for rel, e in man["files"].items() if "sha256_raw" in e and not os.path.exists(os.path.join(HERE, rel))]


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


def clock(ts, label_day):
    t = dt.datetime.fromtimestamp(ts, PT)
    hm = t.strftime("%I:%M %p").lstrip("0")
    return hm if t.strftime("%A") == label_day else f"{t:%a} {hm}"


def point(rows, ts, day, anchor, fixed_label=None):
    """anchor: the unix time the label stands for. Within 4 minutes it gets the fixed label, else its own minute."""
    r, rel, _ = rows[ts]
    before = (anchor - (ts + 60)) // 60
    return {
        "traded_pt": pt_iso(ts),
        "traded_utc": utc_iso(ts),
        "close_usd_per_raw_token": r[4],
        "volume_usd": r[5],
        "minutes_before_anchor": before,
        "stale": before > STALE_MIN,
        "label": fixed_label if fixed_label and before <= LABEL_WINDOW_MIN
        else f"{day} · last trade {clock(ts, day)} PT · on-chain price",
        "traded_line": f"Traded {clock(ts, day)} PT",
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
    gap = (ts - t2) // 60
    out = {"traded_pt": pt_iso(t2), "close_usd_per_raw_token": r[4], "volume_usd": r[5],
           "minutes_before_point": gap, "same_minute": t2 == ts,
           "inside_5_minute_window": gap <= SECOND_POOL_WINDOW_MIN, "source": rel}
    if out["inside_5_minute_window"]:
        out["diff_pct"] = 100 * (r[4] / price - 1)
        out["disagrees_over_1pct"] = abs(out["diff_pct"]) > DISAGREE_PCT
    else:
        out["disagrees_over_1pct"] = None
        out["note"] = "no cross-check trade within 5 minutes: not a check"
    return out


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


def load_multiplier(man, ticker):
    """The latest archived scaledUiAmountConfig read for the ticker's mint."""
    reads = sorted((e["fetched_at_utc"], rel, e) for rel, e in man["files"].items()
                   if e.get("ticker") == ticker and e.get("kind") == "mint_account" and e["http_status"] == 200)
    if not reads:
        sys.exit(f"no archived mint read for {ticker}: run fetch.py --steps multipliers")
    fetched_at, rel, e = reads[-1]
    info = json.loads(read_verified(rel, e))["result"]["value"]["data"]["parsed"]["info"]
    cfg = next(x["state"] for x in info["extensions"] if x["extension"] == "scaledUiAmountConfig")
    read_ts = int(dt.datetime.fromisoformat(fetched_at.replace("Z", "+00:00")).timestamp())
    eff = cfg["newMultiplierEffectiveTimestamp"]
    old, new = float(cfg["multiplier"]), float(cfg["newMultiplier"])
    if eff > read_ts:
        sys.exit(f"{ticker}: a multiplier step is pending at {eff}; handle it before deriving")
    return {"read_utc": fetched_at, "read_ts": read_ts, "source": rel, "raw_config": cfg,
            "never_changed": eff == 0 and old == new == 1.0, "step_ts": eff or None,
            "before_step": old, "current": new}


def multiplier_at(mult, ts):
    """The multiplier in force at ts, or None when the mint's stored config cannot tell."""
    if ts > mult["read_ts"]:
        return None
    if mult["never_changed"] or ts >= mult["step_ts"]:
        return mult["current"]
    return None


def derive_weekend(man, t, src, friday, cg, mult):
    mint = src["mint"]
    fk = friday.isoformat()
    sun, mon = friday + dt.timedelta(days=2), friday + dt.timedelta(days=3)
    start, end = pt_ts(friday, 12, 0), pt_ts(mon, 7, 0)
    deep, outcome, oldest = load_pool(man, f"{t}/deep/{fk}", mint)
    rows2, outcome2, _ = load_pool(man, f"{t}/second/{fk}", mint)
    pag = man["pagination"].get(f"{t}/deep/{fk}", {})
    w = {"friday": fk, "window_pt": [pt_iso(start), pt_iso(end)], "deep_pool_archive": outcome,
         "second_pool_archive": outcome2}
    fetched_to = (int(dt.datetime.fromisoformat(pag["window_end_utc"].replace("Z", "+00:00")).timestamp())
                  if pag else end)
    if mult["never_changed"]:
        w["multiplier_change_in_window"] = False
        w["multiplier_in_window"] = mult["current"]
    elif start <= mult["step_ts"] <= end:
        w["multiplier_change_in_window"] = True
        w["multiplier_step"] = {"at_utc": utc_iso(mult["step_ts"]), "at_pt": pt_iso(mult["step_ts"]),
                                "from": mult["before_step"], "to": mult["current"],
                                "step_pct": 100 * (mult["current"] / mult["before_step"] - 1)}
    elif start > mult["step_ts"] and min(end, fetched_to) <= mult["read_ts"]:
        w["multiplier_change_in_window"] = False
        w["multiplier_in_window"] = mult["current"]
    else:
        w["multiplier_change_in_window"] = "unknown"
    if outcome not in ("ok", "ok_data_ends"):
        w["status"] = "refused" if outcome == "refused" else "not_archived"
        w["note"] = pag.get("error_body") or outcome
        for k in POINTS:
            w[k] = None
        return w
    covered_from = start if outcome == "ok" else oldest

    def make(name, ts, why_null, day, anchor, fixed_label=None):
        if ts is None:
            w[name] = None
            w[name + "_null_reason"] = why_null
            return None
        p = point(deep, ts, day, anchor, fixed_label)
        m = multiplier_at(mult, ts)
        if m is not None:
            p["close_usd_per_share"] = p["close_usd_per_raw_token"] / m
        p["second_pool"] = second_check(rows2, ts, p["close_usd_per_raw_token"])
        p["coingecko_hour"] = cg_check(cg, ts, p["close_usd_per_raw_token"])
        w[name] = p
        return p

    def in_archive(lo):
        return covered_from is not None and lo >= covered_from

    f_lo, f_hi = pt_ts(friday, 12, 55), pt_ts(friday, 12, 59)
    fri = make("friday_point", last_trade(deep, f_lo, f_hi) if in_archive(f_lo) else None,
               "no trade in a deep-pool candle opening 12:55-12:59 PM PT" if in_archive(f_lo)
               else "archive does not reach Friday 12:55 PM PT",
               "Friday", f_hi + 60, LABELS["friday"])
    s_hi = pt_ts(sun, 12, 59)
    make("sunday_point", last_trade(deep, start, s_hi) if fetched_to >= s_hi + 60 else None,
         "no deep-pool trade from Fri 12:00 PM PT to Sun 12:59 PM PT" if fetched_to >= s_hi + 60
         else "Sunday 12:59 PM PT had not happened when the archive was fetched",
         "Sunday", s_hi + 60, LABELS["sunday_in_window"])
    m630 = pt_ts(mon, 6, 30)
    yet = fetched_to >= m630 + 60
    make("monday_0630_point", m630 if yet and m630 in deep and deep[m630][0][5] > 0 else None,
         "No trade at 6:30 AM PT" if yet else "Monday 6:30 AM PT had not happened when the archive was fetched",
         "Monday", m630 + 60, LABELS["monday_0630"])
    make("monday_last_before_0630_point", last_trade(deep, start, m630 - 60) if yet else None,
         "no deep-pool trade from Fri 12:00 PM PT to Mon 6:29 AM PT" if yet
         else "Monday 6:30 AM PT had not happened when the archive was fetched",
         "Monday", m630)
    if fri:
        for k in POINTS[1:]:
            p = w.get(k)
            if not p:
                continue
            p["ratio_vs_friday"] = p["close_usd_per_raw_token"] / fri["close_usd_per_raw_token"]
            if "close_usd_per_share" in p and "close_usd_per_share" in fri:
                p["ratio_vs_friday_per_share"] = p["close_usd_per_share"] / fri["close_usd_per_share"]
    w["status"] = "ok" if fri else "no_friday_trade"
    if fri:
        verdicts = [c["disagrees_over_1pct"] for c in (fri["second_pool"], fri["coingecko_hour"])
                    if c and c.get("disagrees_over_1pct") is not None]
        w["friday_cross_checks_pass"] = (not any(verdicts)) if verdicts else None
    else:
        w["friday_cross_checks_pass"] = None
    flags = []
    for k in POINTS:
        p = w.get(k)
        if not p:
            continue
        if p["stale"]:
            flags.append(f"{k}: stale, last trade {p['minutes_before_anchor']} min before the anchor "
                         f"({p['traded_line']})")
        for src_name in ("second_pool", "coingecko_hour"):
            c = p.get(src_name)
            if c and c.get("disagrees_over_1pct"):
                pct = c.get("outside_bracket_pct")
                flags.append(f"{k}: {src_name} " + (f"{pct:+.2f}% outside the hourly bracket" if pct is not None
                                                     else f"{c['diff_pct']:+.2f}%"))
    if w["multiplier_change_in_window"] is True:
        st = w["multiplier_step"]
        flags.append(f"multiplier stepped {st['step_pct']:+.3f}% inside this weekend ({st['at_utc']}); raw-token "
                     "ratios across it include the step")
    w["flags"] = flags
    return w


def coingecko_unit_evidence(tickers):
    """Median CoinGecko-minus-GeckoTerminal difference on Friday and Sunday points, against the raw-token price and
    against the per-share price, where the multiplier is known and not 1."""
    out = {}
    for t, tk in tickers.items():
        raw, share = [], []
        for w in tk["weekends"]:
            for k in ("friday_point", "sunday_point"):
                p = w.get(k)
                c = p and p.get("coingecko_hour")
                if not (c and c.get("price_usd") and "close_usd_per_share" in p):
                    continue
                if p["close_usd_per_share"] == p["close_usd_per_raw_token"]:
                    continue
                raw.append(100 * (c["price_usd"] / p["close_usd_per_raw_token"] - 1))
                share.append(100 * (c["price_usd"] / p["close_usd_per_share"] - 1))
        if raw:
            out[t] = {"points": len(raw), "median_diff_vs_raw_pct": statistics.median(raw),
                      "median_diff_vs_per_share_pct": statistics.median(share)}
    return out


def main():
    v1 = json.loads(Path(V1).read_text())
    man = json.loads(Path(MANIFEST).read_text())
    for k in ("credit", "onchain_credit"):
        if man[k] != v1[k]:
            sys.exit(f"manifest {k} differs from the v1 file")
    gone = missing_raw(man)
    if gone:
        sys.exit(f"{len(gone)} of {sum('sha256_raw' in e for e in man['files'].values())} raw files are not on disk "
                 f"(first: {gone[0]}): {RAW_PURGED}")
    fridays = sorted({dt.date.fromisoformat(k.split("/")[2]) for k in man["pagination"]})
    out = {
        "schema": "weekend-history/v1",
        "generated_by": "data/weekend-history/derive.py (reads only data/weekend-history/; no network)",
        "archive_manifest_sha256": hashlib.sha256(Path(MANIFEST).read_bytes()).hexdigest(),
        "archive_runs": man["runs"],
        "window_probes": man.get("window_probes", []),
        "unit": UNIT,
        "rules": RULES,
        "labels": LABELS,
        "credit": v1["credit"],
        "onchain_credit": v1["onchain_credit"],
        "sources": {
            "onchain": "GeckoTerminal public API /networks/solana/pools/{pool}/ohlcv/minute (keyless)",
            "coingecko": "CoinGecko public API /coins/{id}/market_chart/range (keyless, hourly)",
            "multiplier": "Solana public RPC getAccountInfo (jsonParsed) on each mint, scaledUiAmountConfig",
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
        mult = load_multiplier(man, t)
        cg = load_coingecko(man, t)
        weekends = [derive_weekend(man, t, {"mint": row["mint"]}, f, cg, mult) for f in fridays]
        for w in weekends:
            summary[w["status"]] += 1
            all_flags += [f"{t} {w['friday']} {x}" for x in w.get("flags", [])]
        out["tickers"][t] = {
            "mint": row["mint"],
            "deep_pool": row["pool"]["address"],
            "second_pool": (row.get("second_source") or {}).get("pool"),
            "coingecko_id": sorted({e["coin_id"] for e in man["files"].values()
                                    if e.get("ticker") == t and e.get("source") == "coingecko"}),
            "multiplier": {
                "read_utc": mult["read_utc"], "source": mult["source"], "scaled_ui_amount_config": mult["raw_config"],
                "current": mult["current"],
                "known_from_utc": None if mult["never_changed"] else utc_iso(mult["step_ts"]),
                "never_changed": mult["never_changed"],
                "note": "The mint stores its current multiplier, the one before it and when that step took effect. "
                        "The current one is known from that step to the read; earlier steps need transaction history, "
                        "so weekends before the step are 'unknown', not 'no change'. A mint with multiplier 1, "
                        "newMultiplier 1 and effective timestamp 0 has never had a step.",
            },
            "weekends": weekends,
        }
    points = [w[k] for tk in out["tickers"].values() for w in tk["weekends"] for k in POINTS if w.get(k)]
    second = [p["second_pool"] for p in points if p.get("second_pool")]
    out["summary"] = {
        "ticker_weekends": summary,
        "friday_cross_checks_fail": [f"{t} {w['friday']}" for t, tk in out["tickers"].items() for w in tk["weekends"]
                                     if w.get("friday_cross_checks_pass") is False],
        "sunday_points": {
            "total": sum(1 for tk in out["tickers"].values() for w in tk["weekends"] if w.get("sunday_point")),
            "labelled_1pm": sum(1 for tk in out["tickers"].values() for w in tk["weekends"]
                                if w.get("sunday_point") and w["sunday_point"]["label"] == LABELS["sunday_in_window"]),
            "stale_over_60_min": sum(1 for tk in out["tickers"].values() for w in tk["weekends"]
                                     if w.get("sunday_point") and w["sunday_point"]["stale"]),
        },
        "monday_last_before_0630_stale_over_60_min": sum(
            1 for tk in out["tickers"].values() for w in tk["weekends"]
            if w.get("monday_last_before_0630_point") and w["monday_last_before_0630_point"]["stale"]),
        "second_pool_checks": {
            "points": len(points),
            "inside_5_minute_window": sum(1 for c in second if c.get("inside_5_minute_window")),
            "older_candle_no_check": sum(1 for c in second if c.get("inside_5_minute_window") is False),
            "no_candle": sum(1 for p in points if not p.get("second_pool") or "inside_5_minute_window" not in p["second_pool"]),
            "disagree_over_1pct": sum(1 for c in second if c.get("disagrees_over_1pct")),
        },
        "coingecko_unit_evidence": coingecko_unit_evidence(out["tickers"]),
        "flags": all_flags,
        "page_edge_candles_with_other_open_high_low": len(EDGE_DIFFS),
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(json.dumps({k: v for k, v in out["summary"].items() if k != "flags"}, indent=1, ensure_ascii=False))
    print(len(all_flags), "flags")


if __name__ == "__main__":
    main()
