#!/usr/bin/env python3
"""Fetch raw weekend price history for the six xStocks, keyless, while GeckoTerminal still serves it.

GeckoTerminal's public OHLCV only answers for the last 180 days (401 beyond). This saves every response
gzipped under raw/ for derive.py. CoinGecko's hackathon rule: stored API data is cleared every 24 hours, so the
CoinGecko and GeckoTerminal files under raw/ are gitignored and deleted within 24 hours
(python3 -I ../purge_raw.py). Only manifest.json (URLs, times, sha256s) and derive.py's weekends.v1.json are
committed; the Solana RPC mint reads are not CoinGecko data and stay.

For each ticker and each weekend (Fri 12:00 PM PT through Mon 7:00 AM PT):
  - 1-minute OHLCV for the deepest USDC pool and the cross-check pool named in
    data/friday-backfill/onchain-reference.v1.json, paged backwards with before_timestamp;
  - CoinGecko keyless coins/{id}/market_chart/range over the whole span, in chunks short enough
    (<= 85 days) that CoinGecko returns hourly points.

Resumable: a page already archived with HTTP 200 is read from disk, not fetched again.
Also reads each mint's scaledUiAmountConfig from the public Solana RPC and probes where the 180-day cutoff sits.
Usage: python3 -I fetch.py [--tickers NVDAx,AAPLx] [--fridays 2026-11-20,...] [--no-coingecko] [--no-geckoterminal]
                           [--steps archive,multipliers,probe]
"""
import argparse
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
V1 = os.path.join(REPO, "data", "friday-backfill", "onchain-reference.v1.json")
MANIFEST = os.path.join(HERE, "manifest.json")
PT = ZoneInfo("America/Los_Angeles")
UTC = dt.timezone.utc

GT = "https://api.geckoterminal.com/api/v2/networks/solana"
CG = "https://api.coingecko.com/api/v3"
GT_HEADERS = {"Accept": "application/json;version=20230302", "User-Agent": "weekend-history-archive/1.0"}
CG_HEADERS = {"Accept": "application/json", "User-Agent": "weekend-history-archive/1.0"}
SOLANA_RPC = "https://api.mainnet-beta.solana.com"
RPC_HEADERS = {"Content-Type": "application/json", "User-Agent": "weekend-history-archive/1.0"}
MIN_GAP_S = {"api.geckoterminal.com": 2.2, "api.coingecko.com": 6.5, "api.mainnet-beta.solana.com": 1.5}
PROBE_POOL_TICKER = "NVDAx"
PROBE_STEP_S = 6 * 3600
TIMEOUT_S = 120
RETRY_WAITS_S = [30, 60, 120, 240]
PAGE_LIMIT = 1000
MAX_PAGES = 12
CG_CHUNK_DAYS = 85

TICKERS = ["NVDAx", "SPYx", "CRCLx", "TSLAx", "QQQx", "AAPLx"]
COINGECKO_IDS = {
    "NVDAx": "nvidia-xstock", "SPYx": "sp500-xstock", "CRCLx": "circle-xstock",
    "TSLAx": "tesla-xstock", "QQQx": "nasdaq-xstock", "AAPLx": "apple-xstock",
}
FIRST_FRIDAY = dt.date(2026, 6, 12)
LAST_FRIDAY = dt.date(2026, 12, 4)


def pt_ts(day, hh, mm):
    return int(dt.datetime(day.year, day.month, day.day, hh, mm, tzinfo=PT).timestamp())


def iso_utc(ts):
    return dt.datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def now_utc():
    return dt.datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def weekend_span(friday):
    """Fri 12:00 PM PT to Mon 7:00 AM PT, as unix seconds."""
    return pt_ts(friday, 12, 0), pt_ts(friday + dt.timedelta(days=3), 7, 0)


def fridays(selected):
    if selected:
        return [dt.date.fromisoformat(s) for s in selected]
    out, f = [], FIRST_FRIDAY
    while f <= LAST_FRIDAY:
        out.append(f)
        f += dt.timedelta(days=7)
    return out


def load_sources():
    v1 = json.loads(Path(V1).read_text())
    src = {}
    for t in TICKERS:
        row = v1["tickers"][t]
        cg_source = row["coingecko_cross_check"]["source"]
        if not os.path.basename(cg_source).startswith(COINGECKO_IDS[t] + "__"):
            sys.exit(f"CoinGecko id for {t} disagrees with the v1 file: {cg_source}")
        second = row.get("second_source") or {}
        src[t] = {
            "mint": row["mint"],
            "deep_pool": row["pool"]["address"],
            "second_pool": second.get("pool") if second.get("kind") == "geckoterminal_pool" else None,
            "coingecko_id": COINGECKO_IDS[t],
        }
    return v1, src


class Fetcher:
    def __init__(self):
        self.last_call = {}

    def get(self, url, headers, data=None):
        """Returns (status, body_bytes, fetched_at_utc, attempts). Retries 429, 5xx and network errors.
        With data, POSTs it (Solana JSON-RPC)."""
        host = urllib.parse.urlsplit(url).hostname
        attempts = []
        for wait in [0] + RETRY_WAITS_S:
            if wait:
                time.sleep(wait)
            gap = MIN_GAP_S[host] - (time.monotonic() - self.last_call.get(host, -1e9))
            if gap > 0:
                time.sleep(gap)
            fetched_at = now_utc()
            self.last_call[host] = time.monotonic()
            try:
                with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers), timeout=TIMEOUT_S) as r:
                    status, body = r.status, r.read()
            except urllib.error.HTTPError as e:
                status, body = e.code, e.read()
            except Exception as e:  # network error or timeout: retry
                attempts.append({"fetched_at_utc": fetched_at, "error": repr(e)})
                print(f"  ! {fetched_at} {url} {e!r}", flush=True)
                continue
            attempts.append({"fetched_at_utc": fetched_at, "http_status": status})
            if status == 429 or status >= 500:
                print(f"  ! {fetched_at} {status} {url}, backing off", flush=True)
                continue
            return status, body, fetched_at, attempts
        return None, None, None, attempts


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def write_gz(path, body):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        with gzip.GzipFile(filename="", mode="wb", fileobj=f, mtime=0) as g:
            g.write(body)
    os.replace(tmp, path)


def read_gz(path):
    with gzip.open(path, "rb") as g:
        return g.read()


def gt_rows(body):
    try:
        return json.loads(body)["data"]["attributes"]["ohlcv_list"]
    except (ValueError, KeyError, TypeError):
        return None


def cg_points(body):
    try:
        return json.loads(body)["prices"]
    except (ValueError, KeyError, TypeError):
        return None


class Manifest:
    def __init__(self, v1):
        if os.path.exists(MANIFEST):
            self.m = json.loads(Path(MANIFEST).read_text())
        else:
            self.m = {
                "schema": "weekend-history-manifest/v1",
                "what": "Raw GeckoTerminal 1-minute OHLCV (deep + cross-check pool) and CoinGecko hourly market_chart/range, "
                        "Fri 12:00 PM PT to Mon 7:00 AM PT, every weekend Jun 12 to Dec 4 2026, archived keyless.",
                "credit": v1["credit"],
                "onchain_credit": v1["onchain_credit"],
                "runs": [],
                "files": {},
                "pagination": {},
            }
        self.m["credit"], self.m["onchain_credit"] = v1["credit"], v1["onchain_credit"]

    def save(self):
        tmp = MANIFEST + ".tmp"
        with open(tmp, "w") as f:
            json.dump(self.m, f, indent=1, sort_keys=True)
            f.write("\n")
        os.replace(tmp, MANIFEST)


def record(man, rel, url, status, body, fetched_at, attempts, extra):
    entry = {"url": url, "fetched_at_utc": fetched_at, "http_status": status, "attempts": attempts, **extra}
    if body is not None:
        entry["sha256_raw"] = sha256(body)
        entry["bytes_raw"] = len(body)
    man.m["files"][rel] = entry
    return entry


def archive_pool(fetcher, man, ticker, role, pool, friday):
    start, end = weekend_span(friday)
    end = min(end, int(time.time()) // 60 * 60)
    key = f"{ticker}/{role}/{friday.isoformat()}"
    pages, before, outcome = [], end, None
    for _ in range(MAX_PAGES):
        url = f"{GT}/pools/{pool}/ohlcv/minute?aggregate=1&before_timestamp={before}&limit={PAGE_LIMIT}&currency=usd&token=base"
        rel = f"raw/{ticker}/geckoterminal/{role}-{pool}/{friday.isoformat()}/before-{before}.json.gz"
        path = os.path.join(HERE, rel)
        old = man.m["files"].get(rel)
        if old and old.get("http_status") == 200 and os.path.exists(path) and sha256(read_gz(path)) == old["sha256_raw"]:
            rows = gt_rows(read_gz(path))
        else:
            status, body, fetched_at, attempts = fetcher.get(url, GT_HEADERS)
            rows = gt_rows(body) if status == 200 else None
            extra = {"source": "geckoterminal", "kind": "ohlcv_minute", "ticker": ticker, "role": role, "pool": pool,
                     "friday": friday.isoformat(), "before_timestamp": before}
            if rows is not None:
                ts = [r[0] for r in rows]
                extra.update(candle_count=len(rows),
                             first_candle_utc=iso_utc(min(ts)) if ts else None,
                             last_candle_utc=iso_utc(max(ts)) if ts else None)
            if body is not None:
                write_gz(path, body)
            record(man, rel, url, status, body, fetched_at, attempts, extra)
            man.save()
            print(f"{fetched_at} {status} {ticker} {role} {friday} before {iso_utc(before)} "
                  f"rows {len(rows) if rows is not None else '-'}", flush=True)
            if status != 200 or rows is None:
                outcome = "refused" if status in (400, 401, 403, 404) else "failed"
                if status is not None:
                    pages.append(rel)
                man.m["pagination"][key] = {"pages": pages, "outcome": outcome, "http_status": status,
                                            "window_start_utc": iso_utc(start), "window_end_utc": iso_utc(end),
                                            "error_body": (body or b"")[:300].decode("utf-8", "replace")}
                man.save()
                return outcome
        pages.append(rel)
        if not rows:
            outcome = "ok_data_ends"
            break
        oldest = min(r[0] for r in rows)
        if oldest <= start:
            outcome = "ok"
            break
        if oldest >= before:  # only the inclusive boundary candle came back: nothing older exists
            outcome = "ok_data_ends"
            break
        before = oldest
    else:
        outcome = "max_pages"
    man.m["pagination"][key] = {"pages": pages, "outcome": outcome, "window_start_utc": iso_utc(start),
                                "window_end_utc": iso_utc(end)}
    man.save()
    return outcome


def archive_coingecko(fetcher, man, ticker, coin_id, frs):
    span_start = weekend_span(frs[0])[0] - 3600
    span_end = min(weekend_span(frs[-1])[1] + 3600, int(time.time()) // 60 * 60)
    chunk = CG_CHUNK_DAYS * 86400
    a = span_start
    while a < span_end:
        b = min(a + chunk, span_end)
        url = f"{CG}/coins/{coin_id}/market_chart/range?vs_currency=usd&from={a}&to={b}"
        rel = f"raw/{ticker}/coingecko/{coin_id}_{a}_{b}.json.gz"
        path = os.path.join(HERE, rel)
        old = man.m["files"].get(rel)
        if not (old and old.get("http_status") == 200 and os.path.exists(path)):
            status, body, fetched_at, attempts = fetcher.get(url, CG_HEADERS)
            pts = cg_points(body) if status == 200 else None
            extra = {"source": "coingecko", "kind": "market_chart_range", "ticker": ticker, "coin_id": coin_id,
                     "from": a, "to": b}
            if pts is not None:
                ts = [p[0] // 1000 for p in pts]
                extra.update(point_count=len(pts), first_point_utc=iso_utc(min(ts)) if ts else None,
                             last_point_utc=iso_utc(max(ts)) if ts else None)
            if body is not None:
                write_gz(path, body)
            record(man, rel, url, status, body, fetched_at, attempts, extra)
            man.save()
            print(f"{fetched_at} {status} {ticker} coingecko {iso_utc(a)}..{iso_utc(b)} "
                  f"points {len(pts) if pts is not None else '-'}", flush=True)
        a = b


def prune_superseded(man, run_started):
    """After a full run, drop manifest entries a newer page replaced, so derive.py finds every listed raw file.

    A weekend still open at the last run (Dec 4) was paged from a later `before_timestamp` this time, and the last CoinGecko
    chunk ended later, so the old files carry different names. They are no longer in `pagination`, and their bodies are gone.
    Old cutoff-probe files go too; their outcomes stay in `window_probes`.
    """
    keep = {rel for pag in man.m["pagination"].values() for rel in pag["pages"]}
    for rel, e in list(man.m["files"].items()):
        stale_page = e.get("kind") == "ohlcv_minute" and rel not in keep
        stale_chunk = e.get("source") == "coingecko" and e["fetched_at_utc"] < run_started
        stale_probe = rel.startswith("raw/_window-probe/") and e["fetched_at_utc"] < run_started
        if stale_page or stale_chunk or stale_probe:
            del man.m["files"][rel]


def archive_multipliers(fetcher, man, src, tickers):
    """The mint's scaledUiAmountConfig (multiplier, newMultiplier, newMultiplierEffectiveTimestamp), read now."""
    for t in tickers:
        mint = src[t]["mint"]
        payload = {"jsonrpc": "2.0", "id": 1, "method": "getAccountInfo", "params": [mint, {"encoding": "jsonParsed"}]}
        status, body, fetched_at, attempts = fetcher.get(SOLANA_RPC, RPC_HEADERS, json.dumps(payload).encode())
        stamp = fetched_at.replace("-", "").replace(":", "")
        rel = f"raw/{t}/solana-rpc/getAccountInfo-{mint}-{stamp}.json.gz"
        if body is not None:
            write_gz(os.path.join(HERE, rel), body)
        record(man, rel, SOLANA_RPC, status, body, fetched_at, attempts,
               {"source": "solana-rpc", "kind": "mint_account", "ticker": t, "mint": mint, "request": payload})
        man.save()
        print(f"{fetched_at} {status} {t} getAccountInfo", flush=True)


def probe_window(fetcher, man, src):
    """Where GeckoTerminal's keyless 180-day cutoff sits right now: 2-candle requests every 6 hours, Jun 5 to Jun 10
    12:00 AM PT, on the NVDAx deep pool. Saves every response."""
    pool = src[PROBE_POOL_TICKER]["deep_pool"]
    lo, hi = pt_ts(dt.date(2026, 6, 5), 0, 0), pt_ts(dt.date(2026, 6, 10), 0, 0)
    probe = {"pool": pool, "ticker": PROBE_POOL_TICKER, "started_at_utc": now_utc(), "results": []}
    for before in range(lo, hi + 1, PROBE_STEP_S):
        url = f"{GT}/pools/{pool}/ohlcv/minute?aggregate=1&before_timestamp={before}&limit=2&currency=usd&token=base"
        status, body, fetched_at, attempts = fetcher.get(url, GT_HEADERS)
        rel = f"raw/_window-probe/{probe['started_at_utc'].replace('-', '').replace(':', '')}/before-{before}.json.gz"
        if body is not None:
            write_gz(os.path.join(HERE, rel), body)
        record(man, rel, url, status, body, fetched_at, attempts,
               {"source": "geckoterminal", "kind": "window_probe", "before_timestamp": before})
        probe["results"].append({"before_pt": dt.datetime.fromtimestamp(before, PT).isoformat(),
                                 "fetched_at_utc": fetched_at, "http_status": status, "file": rel})
        print(f"{fetched_at} {status} probe before {dt.datetime.fromtimestamp(before, PT):%a %b %d %H:%M} PT", flush=True)
    probe["ended_at_utc"] = now_utc()
    refused = [r for r in probe["results"] if r["http_status"] == 401]
    served = [r for r in probe["results"] if r["http_status"] == 200]
    probe["last_refused_before_pt"] = refused[-1]["before_pt"] if refused else None
    probe["first_served_before_pt"] = served[0]["before_pt"] if served else None
    man.m.setdefault("window_probes", []).append(probe)
    man.save()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tickers", default=",".join(TICKERS))
    ap.add_argument("--fridays", default="")
    ap.add_argument("--no-coingecko", action="store_true")
    ap.add_argument("--no-geckoterminal", action="store_true")
    ap.add_argument("--steps", default="archive,multipliers,probe",
                    help="any of archive (pool pages + CoinGecko), multipliers (mint RPC read), probe (180-day cutoff)")
    args = ap.parse_args()
    tickers = [t for t in args.tickers.split(",") if t]
    frs = fridays([s for s in args.fridays.split(",") if s])
    v1, src = load_sources()
    man = Manifest(v1)
    run = {"started_at_utc": now_utc(), "argv": sys.argv[1:]}
    man.m["runs"].append(run)
    man.save()
    fetcher = Fetcher()
    steps = set(args.steps.split(","))
    for t in tickers if "archive" in steps else []:
        if not args.no_geckoterminal:
            for f in frs:
                for role, pool in (("deep", src[t]["deep_pool"]), ("second", src[t]["second_pool"])):
                    if pool:
                        archive_pool(fetcher, man, t, role, pool, f)
        if not args.no_coingecko:
            archive_coingecko(fetcher, man, t, src[t]["coingecko_id"], fridays([]) if not args.fridays else frs)
    if "multipliers" in steps:
        archive_multipliers(fetcher, man, src, tickers)
    if "probe" in steps:
        probe_window(fetcher, man, src)
    if steps >= {"archive", "probe"} and not args.fridays and len(tickers) == len(TICKERS) \
            and not (args.no_coingecko or args.no_geckoterminal):
        prune_superseded(man, run["started_at_utc"])
    run["ended_at_utc"] = now_utc()
    man.save()
    print("run", run["started_at_utc"], "->", run["ended_at_utc"])
    print("Raw CoinGecko and GeckoTerminal files under raw/ are gitignored. Run derive.py now, then delete them "
          "within 24 hours: python3 -I ../purge_raw.py --all")


if __name__ == "__main__":
    main()
