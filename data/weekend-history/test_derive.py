#!/usr/bin/env python3
"""Checks weekends.v1.json against the raw archive and the earlier feasibility files. Run: python3 -I test_derive.py

Raw CoinGecko and GeckoTerminal responses are deleted within 24 hours of a fetch, so the checks that re-read them
skip once they are gone. Everything else runs offline from weekends.v1.json, manifest.json and the kept mint reads."""
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess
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
MISSING = set(derive.missing_raw(MAN))
needs_raw = unittest.skipIf(MISSING, f"{len(MISSING)} raw files gone: {derive.RAW_PURGED}")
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

    @needs_raw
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

    @needs_raw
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


def ts_of(p):
    return int(dt.datetime.fromisoformat(p["traded_utc"].replace("Z", "+00:00")).timestamp())


def at(day, hh, mm):
    return int(dt.datetime(day.year, day.month, day.day, hh, mm, tzinfo=PT).timestamp())


@needs_raw
class RepickFromRaw(unittest.TestCase):
    """An independent, minimal re-selection of every point for all ticker-weekends, straight from the raw pages."""

    def test_all_points(self):
        n = 0
        for t, tk in OUT["tickers"].items():
            for w in tk["weekends"]:
                fri = dt.date.fromisoformat(w["friday"])
                sun, mon = fri + dt.timedelta(days=2), fri + dt.timedelta(days=3)
                start = at(fri, 12, 0)
                end = int(dt.datetime.fromisoformat(
                    MAN["pagination"][f"{t}/deep/{w['friday']}"]["window_end_utc"].replace("Z", "+00:00")).timestamp())
                traded = sorted(ts for ts, r in raw_candles(t, "deep", w["friday"]).items() if r[5] > 0)
                candles = raw_candles(t, "deep", w["friday"])

                def last(lo, hi):
                    hits = [ts for ts in traded if lo <= ts <= hi]
                    return hits[-1] if hits else None

                m630 = at(mon, 6, 30)
                expect = {
                    "friday_point": last(at(fri, 12, 55), at(fri, 12, 59)),
                    "sunday_point": last(start, at(sun, 12, 59)) if end >= at(sun, 13, 0) else None,
                    "monday_0630_point": (m630 if m630 in traded else None) if end >= m630 + 60 else None,
                    "monday_last_before_0630_point": last(start, m630 - 60) if end >= m630 + 60 else None,
                }
                anchors = {"friday_point": at(fri, 13, 0), "sunday_point": at(sun, 13, 0),
                           "monday_0630_point": m630 + 60, "monday_last_before_0630_point": m630}
                for k, ts in expect.items():
                    with self.subTest(ticker=t, friday=w["friday"], point=k):
                        p = w[k]
                        if ts is None:
                            self.assertIsNone(p)
                            continue
                        self.assertEqual(ts_of(p), ts)
                        self.assertEqual(p["close_usd_per_raw_token"], candles[ts][4])
                        gap = (anchors[k] - ts - 60) // 60
                        self.assertEqual(p["minutes_before_anchor"], gap)
                        self.assertEqual(p["stale"], gap > 60)
                        n += 1
        self.assertEqual(len([1 for tk in OUT["tickers"].values() for _ in tk["weekends"]]), 156)
        self.assertGreater(n, 500)


class Labels(unittest.TestCase):
    def points(self, name):
        for t, tk in OUT["tickers"].items():
            for w in tk["weekends"]:
                if w.get(name):
                    yield t, w, w[name]

    def test_one_pm_label_only_inside_the_window(self):
        for name, day, label in (("friday_point", "Friday", derive.LABELS["friday"]),
                                 ("sunday_point", "Sunday", derive.LABELS["sunday_in_window"])):
            for t, w, p in self.points(name):
                opened = dt.datetime.fromisoformat(p["traded_pt"])
                with self.subTest(ticker=t, friday=w["friday"], point=name):
                    if p["label"] == label:
                        self.assertEqual(opened.strftime("%A"), day)
                        self.assertTrue(dt.time(12, 55) <= opened.time() <= dt.time(12, 59))
                    else:
                        self.assertEqual(name, "sunday_point")
                        self.assertIn(opened.strftime("%I:%M %p").lstrip("0") + " PT", p["label"])
                        self.assertTrue(p["label"].startswith("Sunday · last trade "))

    def test_monday_labels(self):
        for t, w, p in self.points("monday_0630_point"):
            self.assertEqual(p["label"], derive.LABELS["monday_0630"])
            self.assertEqual(dt.datetime.fromisoformat(p["traded_pt"]).strftime("%a %H:%M"), "Mon 06:30")
        for t, w, p in self.points("monday_last_before_0630_point"):
            opened = dt.datetime.fromisoformat(p["traded_pt"])
            self.assertTrue(p["label"].startswith("Monday · last trade "))
            self.assertIn(opened.strftime("%I:%M %p").lstrip("0") + " PT", p["label"])

    def test_stale_points_are_flagged(self):
        stale = 0
        for name in ("sunday_point", "monday_last_before_0630_point"):
            for t, w, p in self.points(name):
                if p["stale"]:
                    stale += 1
                    self.assertTrue(any(f.startswith(f"{name}: stale") for f in w["flags"]), (t, w["friday"]))
        self.assertEqual(stale, OUT["summary"]["sunday_points"]["stale_over_60_min"]
                         + OUT["summary"]["monday_last_before_0630_stale_over_60_min"])
        self.assertEqual(feas_stamp(weekend("SPYx", "2026-07-10")["sunday_point"]), "Sun 07-12 05:11")
        self.assertTrue(weekend("SPYx", "2026-07-10")["sunday_point"]["stale"])
        self.assertEqual(weekend("SPYx", "2026-07-10")["sunday_point"]["label"],
                         "Sunday · last trade 5:11 AM PT · on-chain price")


class SecondPoolWindow(unittest.TestCase):
    def test_old_candles_are_no_check(self):
        inside = outside = 0
        for tk in OUT["tickers"].values():
            for w in tk["weekends"]:
                for k in derive.POINTS:
                    c = (w.get(k) or {}).get("second_pool")
                    if not c or "inside_5_minute_window" not in c:
                        continue
                    self.assertEqual(c["inside_5_minute_window"], c["minutes_before_point"] <= 4)
                    if c["inside_5_minute_window"]:
                        inside += 1
                        self.assertEqual(c["disagrees_over_1pct"], abs(c["diff_pct"]) > 1)
                    else:
                        outside += 1
                        self.assertIsNone(c["disagrees_over_1pct"])
                        self.assertNotIn("diff_pct", c)
        sp = OUT["summary"]["second_pool_checks"]
        self.assertEqual((inside, outside), (sp["inside_5_minute_window"], sp["older_candle_no_check"]))


class CrossCheckPass(unittest.TestCase):
    def test_aaplx_sep_25_fails(self):
        w = weekend("AAPLx", "2026-09-25")
        self.assertEqual(w["status"], "ok")
        self.assertIs(w["friday_cross_checks_pass"], False)

    def test_pass_matches_checks(self):
        for tk in OUT["tickers"].values():
            for w in tk["weekends"]:
                f = w["friday_point"]
                if not f:
                    self.assertIsNone(w["friday_cross_checks_pass"])
                    continue
                v = [c["disagrees_over_1pct"] for c in (f["second_pool"], f["coingecko_hour"])
                     if c and c.get("disagrees_over_1pct") is not None]
                self.assertEqual(w["friday_cross_checks_pass"], (not any(v)) if v else None)


class Multiplier(unittest.TestCase):
    def test_archived_read_matches_v1(self):
        for t, row in V1["tickers"].items():
            m = OUT["tickers"][t]["multiplier"]
            self.assertEqual(m["current"], row["scaled_ui_amount"]["multiplier_used"], t)
            self.assertEqual(m["known_from_utc"], row["scaled_ui_amount"]["effective_utc"], t)

    def test_dec_4_per_share_equals_v1(self):
        for t, row in V1["tickers"].items():
            w = weekend(t, "2026-12-04")
            self.assertIs(w["multiplier_change_in_window"], False, t)
            self.assertEqual(w["friday_point"]["close_usd_per_share"], row["price_usd_per_ui_share"], t)

    def test_per_share_only_where_known(self):
        for t, tk in OUT["tickers"].items():
            m = tk["multiplier"]
            since = None if m["never_changed"] else dt.datetime.fromisoformat(m["known_from_utc"].replace("Z", "+00:00"))
            for w in tk["weekends"]:
                for k in derive.POINTS:
                    p = w.get(k)
                    if not p:
                        continue
                    known = since is None or dt.datetime.fromisoformat(p["traded_utc"].replace("Z", "+00:00")) >= since
                    self.assertEqual("close_usd_per_share" in p, known, (t, w["friday"], k))
                    if known:
                        self.assertEqual(p["close_usd_per_share"], p["close_usd_per_raw_token"] / m["current"])

    def test_window_probe_recorded(self):
        probes = MAN["window_probes"]
        self.assertTrue(probes)
        for r in probes[-1]["results"]:
            e = MAN["files"][r["file"]]
            self.assertEqual(e["http_status"], r["http_status"])
            self.assertEqual(e["kind"], "window_probe")
        self.assertNotIn("no_progress", {v["outcome"] for v in MAN["pagination"].values()})


class Manifest(unittest.TestCase):
    def test_sha256_and_counts(self):
        n = 0
        for rel, e in MAN["files"].items():
            if "sha256_raw" not in e or rel in MISSING:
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
        self.assertEqual(on_disk, {rel for rel, e in MAN["files"].items() if "sha256_raw" in e} - MISSING)

    def test_only_coingecko_and_geckoterminal_raw_is_purged(self):
        for rel in MISSING:
            self.assertIn(MAN["files"][rel]["source"], ("coingecko", "geckoterminal"), rel)
        for rel, e in MAN["files"].items():
            if e.get("source") == "solana-rpc":
                self.assertNotIn(rel, MISSING, "the mint reads are Solana RPC data and stay")

    def test_git_tracks_no_coingecko_or_geckoterminal_raw(self):
        try:
            out = subprocess.run(["git", "-C", HERE, "ls-files", "raw"], capture_output=True, text=True, check=True).stdout
        except (OSError, subprocess.CalledProcessError) as exc:
            self.skipTest(f"git unavailable: {exc!r}")
        tracked = out.splitlines()
        self.assertTrue(tracked)
        for rel in tracked:
            self.assertEqual(MAN["files"][rel]["source"], "solana-rpc", rel)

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
