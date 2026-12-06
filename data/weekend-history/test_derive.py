#!/usr/bin/env python3
"""Checks weekends.v1.json against the raw archive and the earlier feasibility files. Run: python3 -I test_derive.py"""
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import sys
import unittest
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import derive  # noqa: E402

PT = ZoneInfo("America/Los_Angeles")
OUT = json.loads(Path(HERE, "weekends.v1.json").read_text())
MAN = json.loads(Path(HERE, "manifest.json").read_text())
V1 = json.loads(Path(REPO, "data", "friday-backfill", "onchain-reference.v1.json").read_text())
FEAS = os.path.join(REPO, "research", "scope-v2-feasibility")
FIELDS = {"fri": "friday_point", "sun": "sunday_point", "mon_0630_close": "monday_0630_point",
          "last_before_0630": "monday_last_before_0630_point"}


def weekend(ticker, friday):
    return next(w for w in OUT["tickers"][ticker]["weekends"] if w["friday"] == friday)


def feas_stamp(p):
    return dt.datetime.fromisoformat(p["traded_pt"]).strftime("%a %m-%d %H:%M")


def raw_candles(ticker, role, friday):
    rows = {}
    for rel in MAN["pagination"][f"{ticker}/{role}/{friday}"]["pages"]:
        if MAN["files"][rel]["http_status"] == 200:
            for r in json.loads(gzip.decompress(Path(HERE, rel).read_bytes()))["data"]["attributes"]["ohlcv_list"]:
                rows[r[0]] = r
    return rows


class FeasibilityFiles(unittest.TestCase):
    def check(self, ticker):
        with open(os.path.join(FEAS, f"weekends-{ticker}.json")) as f:
            old = json.load(f)
        compared = 0
        for row in old:
            w = weekend(ticker, row["friday"])
            self.assertIn(w["status"], ("ok", "no_friday_trade"), row["friday"])
            for k, name in FIELDS.items():
                with self.subTest(ticker=ticker, friday=row["friday"], point=k):
                    p = w[name]
                    if row[k] is None:
                        self.assertIsNone(p)
                    else:
                        self.assertIsNotNone(p, f"{name} null: {w.get(name + '_null_reason')}")
                        self.assertEqual(feas_stamp(p), row[k][0])
                        self.assertEqual(p["close_usd_per_raw_token"], row[k][1])
                    compared += 1
        self.assertEqual(compared, 4 * len(old))
        return len(old)

    def test_nvdax(self):
        self.assertEqual(self.check("NVDAx"), 25)

    def test_aaplx(self):
        self.assertEqual(self.check("AAPLx"), 25)


class FridayDec4MatchesV1(unittest.TestCase):
    """The adopted Friday reference (onchain-reference.v1.json) must come out of this archive unchanged."""

    def test_all_six(self):
        for t, row in V1["tickers"].items():
            with self.subTest(ticker=t):
                p = weekend(t, "2026-12-04")["friday_point"]
                self.assertEqual(p["traded_pt"], row["candle"]["start_pt"])
                self.assertEqual(p["close_usd_per_raw_token"], row["candle"]["close_usd_per_raw_token"])
                self.assertEqual(p["volume_usd"], row["candle"]["volume_usd"])


class HuangWeekend(unittest.TestCase):
    """research/scope-v2.md and scope-v2-feasibility.md §2, Fri Nov 20 to Mon Nov 23 2026."""

    def test_points(self):
        w = weekend("NVDAx", "2026-11-20")
        fri, sun, mon = w["friday_point"], w["sunday_point"], w["monday_0630_point"]
        self.assertEqual(feas_stamp(fri), "Fri 11-20 12:59")
        self.assertEqual(feas_stamp(sun), "Sun 11-22 12:59")
        self.assertEqual(feas_stamp(mon), "Mon 11-23 06:30")
        self.assertEqual(round(fri["close_usd_per_raw_token"], 2), 125.60)
        self.assertEqual(round(sun["close_usd_per_raw_token"], 2), 133.58)
        self.assertEqual(round(mon["close_usd_per_raw_token"], 2), 163.26)
        self.assertEqual(round(1000 * sun["ratio_vs_friday"], 2), 1063.55)
        self.assertEqual(round(1000 * mon["ratio_vs_friday"], 2), 1299.91)
        self.assertEqual(round(100 * (mon["close_usd_per_raw_token"] / sun["close_usd_per_raw_token"] - 1), 2), 22.22)

    def test_coingecko(self):
        w = weekend("NVDAx", "2026-11-20")
        self.assertEqual(round(w["friday_point"]["coingecko_hour"]["price_usd"], 2), 125.99)
        self.assertEqual(round(w["sunday_point"]["coingecko_hour"]["price_usd"], 2), 133.28)
        cg = w["monday_0630_point"]["coingecko_hour"]
        self.assertEqual([round(p[1], 2) for p in cg["bracket"]], [154.31, 167.16])
        self.assertTrue(cg["inside_bracket"])
        self.assertFalse(cg["disagrees_over_1pct"])


class NothingInvented(unittest.TestCase):
    def test_empty_window_gives_none(self):
        fri = dt.date(2026, 11, 20)
        lo, hi = derive.pt_ts(fri, 12, 55), derive.pt_ts(fri, 12, 59)
        self.assertIsNone(derive.last_trade({}, lo, hi))
        outside = {lo - 60: ([lo - 60, 1, 1, 1, 1, 5.0], "x", False), hi + 60: ([hi + 60, 1, 1, 1, 1, 5.0], "x", False)}
        self.assertIsNone(derive.last_trade(outside, lo, hi))
        zero_volume = {hi: ([hi, 1, 1, 1, 1, 0], "x", False)}
        self.assertIsNone(derive.last_trade(zero_volume, lo, hi))

    def test_null_fridays_have_no_traded_candle(self):
        nulls = 0
        for t, tk in OUT["tickers"].items():
            for w in tk["weekends"]:
                if w["status"] != "no_friday_trade":
                    continue
                nulls += 1
                self.assertIsNone(w["friday_point"])
                self.assertTrue(w["friday_point_null_reason"])
                fri = dt.date.fromisoformat(w["friday"])
                lo, hi = derive.pt_ts(fri, 12, 55), derive.pt_ts(fri, 12, 59)
                hits = [r for ts, r in raw_candles(t, "deep", w["friday"]).items() if lo <= ts <= hi and r[5] > 0]
                self.assertEqual(hits, [], f"{t} {w['friday']}")
                for k in ("sunday_point", "monday_0630_point", "monday_last_before_0630_point"):
                    if w[k]:
                        self.assertNotIn("ratio_vs_friday", w[k])
        self.assertGreater(nulls, 0)

    def test_nvdax_jul_3_unavailable(self):
        self.assertIsNone(weekend("NVDAx", "2026-07-03")["friday_point"])

    def test_every_point_is_a_raw_candle(self):
        for t, tk in OUT["tickers"].items():
            for w in tk["weekends"]:
                for k in FIELDS.values():
                    p = w.get(k)
                    if p:
                        ts = int(dt.datetime.fromisoformat(p["traded_utc"].replace("Z", "+00:00")).timestamp())
                        r = raw_candles(t, "deep", w["friday"])[ts]
                        self.assertEqual((r[4], r[5]), (p["close_usd_per_raw_token"], p["volume_usd"]))
                        self.assertGreater(r[5], 0)


class Manifest(unittest.TestCase):
    def test_sha256_and_counts(self):
        n = 0
        for rel, e in MAN["files"].items():
            if "sha256_raw" not in e:
                continue
            body = gzip.decompress(Path(HERE, rel).read_bytes())
            self.assertEqual(hashlib.sha256(body).hexdigest(), e["sha256_raw"], rel)
            self.assertEqual(len(body), e["bytes_raw"], rel)
            if e.get("candle_count") is not None:
                self.assertEqual(len(json.loads(body)["data"]["attributes"]["ohlcv_list"]), e["candle_count"], rel)
            if e.get("point_count") is not None:
                self.assertEqual(len(json.loads(body)["prices"]), e["point_count"], rel)
            n += 1
        self.assertGreater(n, 0)

    def test_every_raw_file_is_in_the_manifest(self):
        on_disk = set()
        for root, _, files in os.walk(os.path.join(HERE, "raw")):
            on_disk |= {os.path.relpath(os.path.join(root, f), HERE) for f in files}
        self.assertEqual(on_disk, {rel for rel, e in MAN["files"].items() if "sha256_raw" in e})

    def test_credit(self):
        for doc in (MAN, OUT):
            self.assertEqual(doc["credit"], "Data by CoinGecko API · Jupiter · xStocks")
            self.assertEqual(doc["onchain_credit"], "On-chain data by GeckoTerminal")
            self.assertEqual((doc["credit"], doc["onchain_credit"]), (V1["credit"], V1["onchain_credit"]))

    def test_derived_from_this_manifest(self):
        sha = hashlib.sha256(Path(HERE, "manifest.json").read_bytes()).hexdigest()
        self.assertEqual(OUT["archive_manifest_sha256"], sha)


if __name__ == "__main__":
    unittest.main(verbosity=2)
