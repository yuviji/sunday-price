#!/usr/bin/env python3
"""Sunday Price live capture: what selling a tokenized stock returns now, next to Friday's reference price.

Every value comes from a live HTTP/RPC response, from our own Friday snapshot files, or is derived from
those by the formulas written into the output. A value that cannot be fetched is null and has an entry
in that token's `unknowns`. Quotes only: no transaction is ever built or signed.
"""
import argparse
import base64
import hashlib
import http.client
import json
import math
import os
import shutil
import struct
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from datetime import time as clock
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from urllib.parse import parse_qsl, quote, urlencode, urlsplit
from zoneinfo import ZoneInfo

VERSION = "0.3"
HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
ET, PT = ZoneInfo("America/New_York"), ZoneInfo("America/Los_Angeles")

TOKENS = {  # symbol: (CoinGecko id, mint)
    "NVDAx": ("nvidia-xstock", "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh"),
    "SPYx": ("sp500-xstock", "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W"),
    "CRCLx": ("circle-xstock", "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1"),
    "TSLAx": ("tesla-xstock", "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB"),
    "QQQx": ("nasdaq-xstock", "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ"),
    "AAPLx": ("apple-xstock", "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp"),
}
TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
USDC, USDC_DECIMALS = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 6
WHIRLPOOL_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
RAYDIUM_CLMM_PROGRAM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK"

CG, CG_PRO = "https://api.coingecko.com/api/v3", "https://pro-api.coingecko.com/api/v3"
GT = "https://api.geckoterminal.com/api/v2/networks/solana"
JUP_HOSTS = ("https://lite-api.jup.ag", "https://api.jup.ag")
XSTOCKS = "https://api.xstocks.fi/api/v2/public/assets"
PUBLIC_RPC = "https://api.mainnet-beta.solana.com"
HOST_GAP_S = {"api.geckoterminal.com": 2.5, "api.coingecko.com": 2.5, "lite-api.jup.ag": 1.1, "api.jup.ag": 1.1}
MAX_RETRIES = 4

REFERENCE_LABEL = "Reference at Friday's regular-session close"  # Jupiter snapshot path only (--reference-source snapshot)
REFERENCE_MISSING = "Last close unavailable"
# The reference must have been fetched in the last five minutes before the bell, and never after it.
REFERENCE_WINDOW = timedelta(minutes=5)
# Default since Dec 5 (the option a): a GeckoTerminal 1-minute candle. Never call this number a close.
ONCHAIN_LABEL = "Friday · 1:00 PM PT · on-chain price"
ONCHAIN_DEFAULT = REPO / "data" / "friday-backfill" / "reference.json"
ONCHAIN_SOURCE = "GeckoTerminal 1-minute OHLCV, deepest USDC pool, empty minutes skipped"
ONCHAIN_RULE = (
    "Last traded 1-minute candle that closes at or before 13:00:00 PT on the Friday, from the deepest USDC pool, with "
    "empty minutes skipped. Its open must be 12:55:00 through 12:59:00 PT. The UI price is the raw close divided by the "
    "scaledUiAmount multiplier. The time shown is the candle's, never a fetch time. No in-window trade means "
    f"'{REFERENCE_MISSING}'. A second pool does not have to trade in the same minute.")
REFUSED_FOLDERS = ("_test", "_late")  # trial runs, and the 1:36 PM PT after-window snapshot (07be5d3)
PYTH_HERMES = "https://hermes.pyth.network/v2/price_feeds"
PYTH_SESSION_FEED = ("NVDA", "b1073854ed24cbc755dc527418f52b7d271f6cc967bbf8d8129112b18860a593")
CREDIT = "Data by CoinGecko API · Jupiter · xStocks"
GT_CREDIT = "On-chain data by GeckoTerminal"

DEEP_PICK, THIN_FALLBACK = "NVDAx", "AAPLx"
DEPTH_MIN_USD = {"total_reserve_in_usd": 1000, "volume_usd_h24": 1000}
DEPTH_RULE = (
    "All six names are ranked from deepest to thinnest by GeckoTerminal total_reserve_in_usd. Equal reserves are ordered "
    "by 24h volume, higher first. A name is excluded if its reserve or 24h volume is missing or below the threshold, or if "
    f"Jupiter gives no route for a $100 sale. The deep pick is always {DEEP_PICK}, whatever its live rank. The thin pick is "
    f"the eligible name with the smallest reserve, other than {DEEP_PICK}. {THIN_FALLBACK} is the fallback only while it is "
    "eligible itself, so it never replaces a thinner eligible name. With no eligible name the thin pick is null.")

FORMULAS = {
    "units": "Every *_pct field is in percent (1.5 means 1.5%). Dollars are USD; USDC is counted at face value.",
    "effective_multiplier": "newMultiplier if now_unix >= newMultiplierEffectiveTimestamp else multiplier",
    "ui_amount": "raw / 10^decimals * effective_multiplier",
    "raw_amount": "ui_amount / effective_multiplier * 10^decimals",
    "shares_ui": "size_usd / CoinGecko USD price per UI token",
    "raw_in": "floor(shares_ui / effective_multiplier * 10^decimals)",
    "you_get_back": "Jupiter outAmount / 10^6, rounded half-up to the cent",
    "total_cost": "value_at_mid - you_get_back, where value_at_mid = shares_ui * CoinGecko price = size_usd",
    "pct_lost": "(value_at_mid - exact proceeds) / value_at_mid * 100",
    "spread_and_other_pct": "pct_lost - price_impact_pct - fee_pct, only when both are known. It can be negative: "
                            "Jupiter measures impact against its own reference price, not CoinGecko's.",
    "crosscheck_diff_pct": "(best_route_out - pool_route_out) / pool_route_out * 100",
    "friday_reference_price": f"friday_reference.reference_price, labelled '{ONCHAIN_LABEL}' by default: the raw "
                              "close of the chosen GeckoTerminal candle / multiplier_used. The token's own on-chain "
                              "price, not the stock's, and not an exchange closing print.",
    "friday_value_of_same_shares": "shares_ui * friday_reference_price: what the same shares were worth on Friday",
    "weekend_vs_friday_pct": "(exact proceeds / friday_value_of_same_shares - 1) * 100",
    "shares_per_100_at_friday_reference": "100 / friday_reference_price",
    "friday_100_after_weekend_sale": "(100 / friday_reference_price) * (exact proceeds / shares_ui): what $100 of "
                                     "shares on Friday sells for now, at this quote's realised price per share",
}


def stamp(now=None):
    now = now or datetime.now(timezone.utc)
    pt = now.astimezone(PT)
    return {"captured_at_utc": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "captured_at_pt": pt.isoformat(timespec="seconds"),
            "captured_at_pt_label": f"{pt:%a %b} {pt.day}, {pt.year} {pt.hour % 12 or 12}:{pt:%M %p} PT"}


def num(value):
    """Float from a JSON number or numeric string; None when it is not a finite number."""
    try:
        result = float(value)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def cents(value):
    return float(Decimal(str(value)).quantize(Decimal("0.01"), ROUND_HALF_UP))


def dig(obj, *path):
    """Nested lookup that returns None as soon as a step is missing."""
    for key in path:
        try:
            obj = obj[key]
        except (KeyError, IndexError, TypeError):
            return None
    return obj


def b58(raw):
    alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    n, out = int.from_bytes(raw, "big"), ""
    while n:
        n, rem = divmod(n, 58)
        out = alphabet[rem] + out
    return "1" * (len(raw) - len(raw.lstrip(b"\0"))) + out


class Unknowns(list):
    def add(self, field, reason):
        self.append({"field": field, "reason": reason})

    def check(self, prefix, record, keys, reason):
        for key in keys:
            if record.get(key) is None:
                self.add(f"{prefix}.{key}", reason)


class Response:
    def __init__(self, status, text, source, error):
        self.status, self.text, self.source, self.error = status, text, source, error
        try:
            self.json = json.loads(text)
        except ValueError:
            self.json = None
        self.ok = status == 200 and self.json is not None

    def why(self, if_ok="not in the response"):
        return if_ok if self.ok else self.error or f"HTTP {self.status}: {self.text[:500]}"


class Client:
    """HTTP with per-host pacing, retries, and a copy of every response body."""

    def __init__(self, raw_dir, rpc_url, cg_key):
        self.raw_dir, self.rpc_url, self.cg_key = raw_dir, rpc_url, cg_key
        self.index, self.last_call, self.once = [], {}, {}
        self.rpc_shown, secrets = PUBLIC_RPC, [cg_key]
        if rpc_url != PUBLIC_RPC:  # Providers put keys in the path, query or subdomain, so none of the URL is recorded.
            rpc, self.rpc_shown = urlsplit(rpc_url), "custom RPC from SOLANA_RPC_URL"
            secrets += [rpc_url, rpc.hostname, rpc.password, *rpc.path.split("/"), *(v for _, v in parse_qsl(rpc.query))]
        self.secrets = sorted((s for s in secrets if s and len(s) >= 8), key=len, reverse=True)

    def scrub(self, text):
        for secret in self.secrets:
            text = text.replace(secret, "[redacted]")
        return text

    def fetch(self, label, url, headers=None, body=None, shown_url=None):
        host = urlsplit(url).hostname
        headers = {"User-Agent": f"sunday-price-capture/{VERSION}", "Accept": "application/json", **(headers or {})}
        if body:
            headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode() if body else None
        for attempt in range(MAX_RETRIES + 1):
            time.sleep(max(0, HOST_GAP_S.get(host, 0.4) - (time.monotonic() - self.last_call.get(host, -1e9))))
            status, raw, error, retry_after = None, b"", None, ""
            try:
                try:
                    reply = urllib.request.urlopen(urllib.request.Request(url, data, headers), timeout=25)
                except urllib.error.HTTPError as exc:
                    reply = exc  # also a readable response
                with reply:
                    raw, retry_after = reply.read(), reply.headers.get("Retry-After") or ""
                    status = reply.status
            except (OSError, http.client.HTTPException) as exc:
                error = self.scrub(f"{type(exc).__name__}: {exc}")
            self.last_call[host] = time.monotonic()
            text = self.scrub(raw.decode("utf-8", errors="replace"))
            name = f"{len(self.index) + 1:03d}-{label}.json" if status and self.raw_dir else None
            if name:
                (self.raw_dir / name).write_text(text, encoding="utf-8")
            source = {"url": self.scrub(shown_url or url), "http_status": status, "raw_file": name, **stamp()}
            self.index.append({**source, "request_body": body, "error": error})
            if status and status != 429 and status < 500:
                break
            if attempt < MAX_RETRIES:
                print(f"  retry {attempt + 1}/{MAX_RETRIES} {label}: {error or f'HTTP {status}'}", file=sys.stderr)
                time.sleep(min(int(retry_after) if retry_after.isdigit() else 3 * 2 ** attempt, 65))
        return Response(status, text, source, error)

    def fetch_once(self, label, url):
        if label not in self.once:
            self.once[label] = self.fetch(label, url)
        return self.once[label]

    def rpc(self, label, method, params):
        """Returns (result or None, error string or None, source)."""
        body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
        r = self.fetch(f"rpc-{label}", self.rpc_url, body=body, shown_url=self.rpc_shown)
        result = dig(r.json, "result") if r.ok else None
        error = None if result is not None else r.why(f"RPC error: {json.dumps(dig(r.json, 'error'))}")
        return result, error, {**r.source, "rpc_method": method}


def refused_path(path):
    return any(part.startswith(REFUSED_FOLDERS) for part in Path(path).parts)


def bell_pt(day):
    return datetime.combine(day, clock(16), ET).astimezone(PT)


def onchain_row(row):
    """A reference.json row as is, or an onchain-reference/v1 ticker mapped onto the same fields."""
    if not isinstance(row, dict) or "candle" not in row:
        return row
    candle, candle_start, one_minute = row.get("candle") or {}, None, False
    try:
        start, end = (datetime.fromisoformat(candle[k]) for k in ("start_pt", "end_pt"))
        candle_start = start.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if start.tzinfo else None
        one_minute = end - start == timedelta(minutes=1)
    except (KeyError, TypeError, ValueError):
        pass
    status = ("forward_filled is not false" if candle.get("forward_filled") is not False else
              "not a 1-minute candle" if not one_minute else "ok" if row.get("pass") is True else "not passed in the v1 file")
    return {"status": status, "pool": dig(row, "pool", "address"), "candle_open_pt": candle.get("start_pt"), "candle_open_utc": candle_start,
            "close": candle.get("close_usd_per_raw_token"), "volume_usd": candle.get("volume_usd"),
            "multiplier_used": dig(row, "scaled_ui_amount", "multiplier_used"),
            "multiplier_effective_utc": dig(row, "scaled_ui_amount", "effective_utc"),
            "price_usd_per_ui_share": row.get("price_usd_per_ui_share")}


def evaluate_onchain(row, day):
    """Returns (reason it fails the adopted rule, or None if it passes; parsed candle open)."""
    bell = bell_pt(day)
    if not isinstance(row, dict):
        return "no row for this name in the reference file", None
    if row.get("status") != "ok":
        return f"the reference file marks this name {row.get('status')!r}, not ok", None
    try:
        opened = datetime.fromisoformat(row["candle_open_pt"])
        opened_utc = datetime.fromisoformat(row["candle_open_utc"].replace("Z", "+00:00"))
    except (KeyError, TypeError, ValueError, AttributeError):
        return "candle_open_pt or candle_open_utc is missing or unreadable", None
    if opened.tzinfo is None or opened != opened_utc:
        return "candle_open_pt has no UTC offset or disagrees with candle_open_utc", None
    if opened.second or opened.microsecond:
        return "the candle does not open on a whole minute", None
    if not bell - REFERENCE_WINDOW <= opened <= bell - timedelta(minutes=1):
        return (f"the candle opens at {opened.astimezone(PT):%Y-%m-%d %H:%M:%S} PT, outside the window: it must open "
                f"{bell - REFERENCE_WINDOW:%H:%M} through {bell - timedelta(minutes=1):%H:%M} PT on {day} so it "
                f"closes by {bell:%H:%M:%S} PT"), None
    close, mult, ui, volume = (num(row.get(k)) for k in ("close", "multiplier_used", "price_usd_per_ui_share", "volume_usd"))
    if not close or close <= 0:
        return "the candle has no close", None
    if row.get("price_used") is not None and num(row["price_used"]) != close:
        return "price_used differs from the candle close", None
    if not volume or volume <= 0:
        return "no volume in that minute, so it is an empty interval", None
    if not mult or mult <= 0:
        return "no multiplier_used, so the raw price cannot become a per-share price", None
    if ui is None or abs(ui - close / mult) > 1e-12 * close / mult:
        return "price_usd_per_ui_share is not close / multiplier_used", None
    if not row.get("pool"):
        return "no pool address", None
    return None, opened


def check_saved_candles(ref_path, symbol, row, opened, day):
    """Re-reads the saved GeckoTerminal response, so an edited reference file cannot pass.
    Returns (reason it fails or None, note)."""
    body, url = (ref_path.parent / "raw" / f"{symbol}__gt-ohlcv-minute-nofill.{ext}" for ext in ("json", "url"))
    if not body.is_file():
        return None, f"no saved response at {body}; values not re-checked"
    try:
        candles = json.loads(body.read_text(encoding="utf-8"))["data"]["attributes"]["ohlcv_list"]
        if url.is_file() and f"/pools/{row['pool']}/ohlcv/minute" not in url.read_text(encoding="utf-8"):
            return f"{url.name} is for another pool than {row['pool']}", None
    except (OSError, ValueError, TypeError, KeyError) as exc:
        return f"cannot read {body.name}: {exc!r}", None
    start, last = int(opened.timestamp()), int(bell_pt(day).timestamp()) - 60
    match = [c for c in candles if c[0] == start]
    if not match or num(match[0][4]) != num(row["close"]) or num(match[0][5]) != num(row["volume_usd"]):
        return f"the candle does not match {body.name}", None
    later = sorted(c[0] for c in candles if start < c[0] <= last and (num(c[5]) or 0) > 0)
    if later:
        at = datetime.fromtimestamp(later[-1], timezone.utc).astimezone(PT)
        return f"{body.name} has a later traded minute that also closes by the bell ({at:%H:%M} PT)", None
    return None, f"close, volume and 'last traded minute' match {body.relative_to(ref_path.parent)}"


def load_onchain_reference(path, day, symbol, unknowns):
    """Friday's on-chain reference (the option a). Never filled from live data, a later snapshot or another date."""
    bell = bell_pt(day)
    out = {"label": ONCHAIN_LABEL, "status": REFERENCE_MISSING, "reason": None, "reference_price": None,
           "close_date": day.isoformat(), "bell_pt": bell.isoformat(), "reference_file": str(path),
           "selected_by": ONCHAIN_RULE, "source": ONCHAIN_SOURCE, "reference_time_pt": None,
           "reference_time_label": None, "time_basis": "candle open minute (the candle ends 60 s later), not a fetch time"}

    def unavailable(reason):
        out["reason"] = reason
        unknowns.add("friday_reference", f"{REFERENCE_MISSING}: {reason}")
        return out

    if refused_path(Path(path).resolve()):
        return unavailable(f"{path} is under a {' or '.join(REFUSED_FOLDERS)} folder, which never supplies the reference")
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return unavailable(f"cannot read the reference file: {exc!r}")
    if dig(data, "schema"):
        if data.get("label") != ONCHAIN_LABEL or data.get("close_date") != day.isoformat():
            return unavailable(f"the v1 file's label or close_date does not match '{ONCHAIN_LABEL}' on {day}")
        data = data.get("tickers")
    row = onchain_row(dig(data, symbol))
    reason, opened = evaluate_onchain(row, day)
    if not reason:
        reason, note = check_saved_candles(Path(path), symbol, row, opened, day)
        out["saved_response_check"] = note
    if reason:
        return unavailable(f"{symbol}: {reason}")
    pt = opened.astimezone(PT)
    out.update(status="ok", reference_price=row["price_usd_per_ui_share"], reference_time_pt=pt.isoformat(),
               reference_time_label=f"{pt.hour % 12 or 12}:{pt:%M %p} PT", candle_open_pt=pt.isoformat(),
               candle_open_utc=row["candle_open_utc"], candle_end_pt=(pt + timedelta(minutes=1)).isoformat(),
               pool=row["pool"], close_usd_per_raw_token=num(row["close"]), multiplier_used=num(row["multiplier_used"]),
               multiplier_effective_utc=row.get("multiplier_effective_utc"), volume_usd=num(row["volume_usd"]),
               formula="reference_price = close_usd_per_raw_token / multiplier_used")
    return out


def load_reference(friday_dir, run_stamp, day, symbol, mint, unknowns):
    """Friday's reference from our own Jupiter snapshot files. Never filled from live data or another date."""
    bell = datetime.combine(day, clock(16), ET).astimezone(PT)
    opens = bell - REFERENCE_WINDOW
    window = f"fetched_at_pt from {opens:%H:%M:%S} through {bell:%H:%M:%S} PT inclusive on {day}"
    rule = f"--reference-run {run_stamp}, allowed only with {window}" if run_stamp else f"last usable run with {window}"
    index = friday_dir / "index.jsonl"
    out = {"label": REFERENCE_LABEL, "status": REFERENCE_MISSING, "reason": None, "reference_price": None,
           "close_date": day.isoformat(), "bell_pt": bell.isoformat(), "index_file": str(index), "selected_by": rule,
           "first_run_after_close": None}

    def unavailable(reason):
        out["reason"] = reason
        unknowns.add("friday_reference", f"{REFERENCE_MISSING}: {reason}")
        return out

    def raw_value(row, *path):
        """The value as it stands in the saved response body, so an edited index cannot pass."""
        try:
            return dig(json.loads((friday_dir / row["raw_file"]).read_text(encoding="utf-8")), *path)
        except (OSError, ValueError, TypeError, KeyError):
            return None

    def fetched_at(row):
        """The actual fetch time. Not the scheduled minute, and not Jupiter's stockData.updatedAt."""
        at = datetime.fromisoformat(row["fetched_at_pt"])
        return at.astimezone(PT) if at.tzinfo else at.replace(tzinfo=PT)

    def usable(row):
        """Everything except the time window."""
        price = row.get("stock_price")
        return (row.get("source") == "jupiter-price-v3" and row.get("status") == "ok"
                and type(price) in (int, float) and math.isfinite(price) and price > 0
                and raw_value(row, mint, "stockData", "price") == price
                and not refused_path(friday_dir.resolve() / row["raw_file"]))

    def describe(row):
        quote_row = next((r for r in rows if r["run"] == row["run"] and r["source"] == "xstocks-price-data"), {})
        xstocks = quote_row.get("quote") if quote_row.get("status") == "ok" else None
        try:
            drift = round((datetime.fromisoformat(row["stock_updated_at"]) - bell).total_seconds(), 1)
        except (KeyError, TypeError, ValueError):
            drift = None
        return {"reference_price": row["stock_price"], "source": "Jupiter Price v3 stockData.price",
                "stock_updated_at": row.get("stock_updated_at"), "stock_updated_seconds_after_bell": drift,
                "fetched_at_utc": row["fetched_at_utc"], "fetched_at_pt": row["fetched_at_pt"],
                "xstocks_quote": xstocks if xstocks == raw_value(quote_row, "quote") else None,
                "xstocks_fetched_at_utc": quote_row.get("fetched_at_utc"), "run": row["run"],
                "files": [f"run-{row['run']}.json", row["raw_file"], quote_row.get("raw_file")]}

    try:
        rows = [json.loads(line) for line in index.read_text(encoding="utf-8").splitlines() if line.strip()]
        rows = [r for r in rows if r["ticker"] == symbol]
        runs = sorted(((fetched_at(r), r) for r in rows if usable(r)), key=lambda x: x[0])
    except (OSError, ValueError, TypeError, KeyError) as exc:
        return unavailable(f"cannot read the snapshot index: {exc!r}")
    after = [r for at, r in runs if at > bell and at.date() == day]
    if after:
        out["first_run_after_close"] = {"note": "Context only. Never the reference.", **describe(after[0])}
    if run_stamp:
        runs = [(at, r) for at, r in runs if r["run"] == run_stamp]
    chosen = [r for at, r in runs if opens <= at <= bell]
    if not chosen:
        refused = f"run {run_stamp} refused, it was fetched at {runs[-1][0].isoformat()}" if run_stamp and runs else \
            f"no usable snapshot for {symbol}"
        return unavailable(f"{refused} ({rule})")
    out.update(describe(chosen[-1]), status="ok")
    unknowns.check("friday_reference", out, ["xstocks_quote", "stock_updated_at"], "not confirmed in this run's files")
    return out


def jupiter_prices(client, label, mints):
    for host in JUP_HOSTS:
        r = client.fetch(label, f"{host}/price/v3?ids={','.join(mints)}")
        if r.ok and any(dig(r.json, mint) for mint in mints):
            break
    return r


def capture_underlying(client, symbol, mint, unknowns):
    j = jupiter_prices(client, f"{symbol}-jup-price", [mint])
    asset = client.fetch(f"{symbol}-xstocks-asset", f"{XSTOCKS}/{symbol}")
    price = client.fetch(f"{symbol}-xstocks-price", f"{XSTOCKS}/{symbol}/price-data")
    token, trading = dig(j.json, mint) or {}, dig(asset.json, "trading") or {}
    out = {"label": "Live at capture time. Never the Friday reference.",
           "jupiter": {"stock_price": num(dig(token, "stockData", "price")),
                       "stock_updated_at": dig(token, "stockData", "updatedAt"), "usd_price": num(token.get("usdPrice")),
                       "liquidity": num(token.get("liquidity")), "source": j.source,
                       "scaled_ui_config": token.get("scaledUiConfig", "absent") if token else None},
           "xstocks": {"quote": num(dig(price.json, "quote")), "current_period": trading.get("currentPeriod"),
                       "open_now": trading.get("openNow"), "next_change_at": trading.get("nextChangeAt"),
                       "asset_source": asset.source, "source": price.source}}
    unknowns.check("underlying_live.jupiter", out["jupiter"], list(out["jupiter"]), j.why())
    unknowns.check("underlying_live.xstocks", out["xstocks"], ["quote"], price.why())
    unknowns.check("underlying_live.xstocks", out["xstocks"], ["current_period", "open_now", "next_change_at"], asset.why())
    return out


def scaled_ui_amount(info):
    """Returns (extensions by name, config, unix time checked, multiplier in force, which field applies)."""
    ext = {e["extension"]: e.get("state") or {} for e in info.get("extensions") or []}
    scaled, now, effective, applies = ext.get("scaledUiAmountConfig"), int(time.time()), None, None
    if scaled:
        applies = "newMultiplier" if now >= int(scaled["newMultiplierEffectiveTimestamp"]) else "multiplier"
        effective = num(scaled[applies])
    elif ext:  # The extension list was read and does not contain it.
        scaled, effective, applies = "absent", 1.0, "1, because the mint verifiably has no scaledUiAmountConfig"
    return ext, scaled, now, effective, applies


def capture_mint(client, symbol, mint, unknowns):
    result, error, source = client.rpc(f"{symbol}-mint", "getAccountInfo", [mint, {"encoding": "jsonParsed"}])
    info = dig(result, "value", "data", "parsed", "info")
    if not info:
        unknowns.add("token2022", error or "mint account not found or not parsed by the RPC")
        return {"effective_multiplier": None, "decimals": None, "mint_matches_symbol": None, "source": source}
    ext, scaled, now, effective, applies = scaled_ui_amount(info)
    name, on_chain_symbol = (dig(ext, "tokenMetadata", k) for k in ("name", "symbol"))
    raw_supply, decimals, owner = info["supply"], info["decimals"], result["value"]["owner"]
    out = {"owner_program": owner, "is_token_2022": owner == TOKEN_2022, "decimals": decimals, "name": name,
           "symbol": on_chain_symbol, "mint_matches_symbol": on_chain_symbol == symbol,
           "scaled_ui_amount_config": scaled, "applies": applies, "evaluated_at_unix": now,
           "effective_multiplier": effective,
           "how_applied": {k: FORMULAS[k] for k in ("effective_multiplier", "ui_amount", "raw_amount")},
           "supply_raw": raw_supply, "supply_ui": int(raw_supply) / 10 ** decimals * effective if effective else None,
           "issuer_controls": {"paused": dig(ext, "pausableConfig", "paused"),
                               "freeze_authority": info.get("freezeAuthority"),
                               "permanent_delegate": dig(ext, "permanentDelegate", "delegate")}, "source": source}
    unknowns.check("token2022", out, ["effective_multiplier"], "no usable scaledUiAmountConfig in the mint account")
    if on_chain_symbol != symbol:
        unknowns.add("token2022.symbol", f"MISMATCH: on-chain symbol is {on_chain_symbol!r}, expected {symbol!r}")
    return out


def capture_coingecko(client, symbol, cg_id, mint, unknowns):
    coin = client.fetch(f"{symbol}-cg-coin", f"{CG}/coins/{cg_id}?localization=false&tickers=false&market_data=false"
                                             "&community_data=false&developer_data=false")
    contract = dig(coin.json, "detail_platforms", "solana", "contract_address")
    out = {"id": cg_id, "solana_contract": contract, "contract_matches_mint": contract == mint if contract else None,
           "coin_source": coin.source, "keyed_endpoints": capture_keyed(client, symbol, mint, unknowns)}
    # Fetched last so it sits as close as possible to the sell quotes.
    price = client.fetch(f"{symbol}-cg-price", f"{CG}/simple/price?ids={cg_id}&vs_currencies=usd"
                                               "&include_last_updated_at=true&precision=full")
    updated = dig(price.json, cg_id, "last_updated_at")
    out.update(mid_usd_per_ui_token=num(dig(price.json, cg_id, "usd")), last_updated_at=updated,
               age_seconds_at_fetch=int(time.time()) - updated if updated else None, source=price.source)
    unknowns.check("coingecko", out, ["solana_contract"], coin.why())
    unknowns.check("coingecko", out, ["mid_usd_per_ui_token", "last_updated_at"], price.why())
    return out


def capture_keyed(client, symbol, mint, unknowns):
    """Endpoints that need a paid CoinGecko key. Without one they are recorded as needs_key."""
    listing = client.fetch_once("cg-rwa-list", f"{CG}/rwas/list")
    ids = [x["id"] for x in (listing.json if listing.ok else []) if x.get("symbol") == symbol[:-1].lower()]
    rwa_id = ids[0] if len(ids) == 1 else None
    paths = {"onchain_token": f"/onchain/networks/solana/tokens/{mint}",
             "onchain_pools": f"/onchain/networks/solana/tokens/{mint}/pools"}
    if rwa_id:
        paths.update(rwa_market_chart=f"/rwas/{rwa_id}/market_chart?vs_currency=usd&days=7",
                     rwa_tickers=f"/rwas/{rwa_id}/tickers")
    else:
        unknowns.add("coingecko.keyed_endpoints.rwa_id", listing.why(f"/rwas/list has {len(ids)} matches for this ticker"))
    out = {"rwa_id": rwa_id, "rwa_id_source": listing.source}
    for name, path in paths.items():
        out[name] = {"status": "needs_key", "path": path}
        reason = "needs_key: COINGECKO_API_KEY is not set"
        if client.cg_key:
            r = client.fetch(f"{symbol}-cgpro-{name}", CG_PRO + path, {"x-cg-pro-api-key": client.cg_key})
            out[name].update(status="ok" if r.ok else "error", source=r.source)
            reason = None if r.ok else r.why()
        if reason:
            unknowns.add(f"coingecko.keyed_endpoints.{name}", reason)
    return out


def jupiter_quote(client, label, mint, raw_in, dex=None):
    params = {"inputMint": mint, "outputMint": USDC, "amount": raw_in, "slippageBps": 50}
    if dex:
        params["dexes"] = dex
    errors = []
    for host in JUP_HOSTS:
        r = client.fetch(label, f"{host}/swap/v1/quote?{urlencode(params, quote_via=quote)}")
        if r.ok and dig(r.json, "outAmount"):
            q, impact = r.json, num(r.json.get("priceImpactPct"))
            hops = [{"percent": h.get("percent"), "label": dig(h, "swapInfo", "label"),
                     "amm_key": dig(h, "swapInfo", "ammKey"), "input_mint": dig(h, "swapInfo", "inputMint"),
                     "output_mint": dig(h, "swapInfo", "outputMint")} for h in q.get("routePlan") or []]
            return {"ok": True, "in_amount_raw": q.get("inAmount"), "out_usdc_raw": q["outAmount"],
                    "out_usdc": int(q["outAmount"]) / 10 ** USDC_DECIMALS,
                    "price_impact_pct": None if impact is None else impact * 100, "route": hops,
                    "context_slot": q.get("contextSlot"), "swap_usd_value": num(q.get("swapUsdValue")),
                    "dexes_constraint": dex, "error": None, "source": r.source}
        errors.append({"http_status": r.status, "body": r.text[:2000], "error": r.error})
        if r.status == 400:  # Jupiter's answer about this route, not an outage: the other host adds nothing.
            break
    return {"ok": False, "in_amount_raw": None, "out_usdc_raw": None, "out_usdc": None, "price_impact_pct": None, "route": [],
            "swap_usd_value": None, "dexes_constraint": dex, "error": errors, "source": r.source}


def gt_pool(pool):
    a = dig(pool, "attributes") or {}
    return {"address": a.get("address"), "dex": dig(pool, "relationships", "dex", "data", "id"), "name": a.get("name"),
            "reserve_in_usd": num(a.get("reserve_in_usd")), "volume_usd_h24": num(dig(a, "volume_usd", "h24"))}


def capture_geckoterminal(client, symbol, mint, unknowns):
    """Returns (record, pools with a known reserve, deepest first)."""
    token = client.fetch(f"{symbol}-gt-token", f"{GT}/tokens/{mint}")
    a = dig(token.json, "data", "attributes") or {}
    out = {"note": "GeckoTerminal prices one RAW token (UI price x multiplier). Never mix it with the CoinGecko price.",
           "price_usd_per_raw_token": num(a.get("price_usd")), "total_reserve_in_usd": num(a.get("total_reserve_in_usd")),
           "volume_usd_h24": num(dig(a, "volume_usd", "h24")), "source": token.source}
    unknowns.check("geckoterminal", out, list(out), token.why())
    page = client.fetch(f"{symbol}-gt-pools", f"{GT}/tokens/{mint}/pools?page=1")
    pools = [p for p in dig(page.json, "data") or [] if gt_pool(p)["reserve_in_usd"]]
    pools.sort(key=lambda p: gt_pool(p)["reserve_in_usd"], reverse=True)
    if not pools:
        unknowns.add("geckoterminal.top_pools_by_reserve", page.why("no pool with a known reserve"))
    out.update(top_pools_by_reserve=[gt_pool(p) for p in pools[:3]], pools_source=page.source,
               top_pools_scope="Pools with a known reserve on GeckoTerminal's first page for this token")
    return out, pools


def select_pool(client, symbol, pool, mint, best, gt_pools, unknowns):
    """Jupiter's first-hop pool if GeckoTerminal lists it, else GeckoTerminal's deepest USDC pool."""
    hop = next((h for h in best["route"] if h["input_mint"] == mint), None) if best else None
    detail = client.fetch(f"{symbol}-gt-pool-jupiter-hop", f"{GT}/pools/{hop['amm_key']}") if hop else None
    pool["jupiter_first_hop"] = hop
    if detail and detail.ok:
        pool.update(selected_by="jupiter_route", address=hop["amm_key"])
    else:
        pool["fallback_reason"] = "no Jupiter best route to take a pool from" if not hop else \
            f"GeckoTerminal lookup of Jupiter's first-hop pool ({hop['label']}) failed: {detail.why()}"
        top = next((p["attributes"]["address"] for p in gt_pools
                    if dig(p, "relationships", "base_token", "data", "id") == f"solana_{mint}"
                    and dig(p, "relationships", "quote_token", "data", "id") == f"solana_{USDC}"), None)
        if not top:
            return unknowns.add("pool_used", pool["fallback_reason"] + "; no GeckoTerminal USDC pool with a known reserve")
        pool.update(selected_by="gt_top_usdc_pool", address=top)
        detail = client.fetch(f"{symbol}-gt-pool", f"{GT}/pools/{top}")
    a = dig(detail.json, "data", "attributes") or {}
    prices = ("base_token_price_usd", "quote_token_price_usd", "base_token_price_quote_token", "pool_fee_percentage")
    pool["geckoterminal"] = {**gt_pool(dig(detail.json, "data")), **{k: num(a.get(k)) for k in prices},
                             "transactions_h24": dig(a, "transactions", "h24"), "source": detail.source}
    unknowns.check("pool_used.geckoterminal", pool["geckoterminal"], list(pool["geckoterminal"]),
                   detail.why("GeckoTerminal returned null"))


def read_pool_onchain(client, symbol, pool, mint, mult, mid, unknowns):
    """Adds DEX label, fee and vault balances to `pool`. Anything that fails a check stays null."""
    def account(name, address):
        result, error, source = client.rpc(f"{symbol}-{name}", "getAccountInfo", [address, {"encoding": "base64"}])
        blob = base64.b64decode(dig(result, "value", "data", 0) or "")
        return dig(result, "value", "owner"), blob, error or (None if blob else "account not found"), source

    def is_account(blob, name, size):
        return len(blob) >= size and blob[:8] == hashlib.sha256(f"account:{name}".encode()).digest()[:8]

    def keys(*offsets):
        return [b58(data[o:o + 32]) for o in offsets]

    owner, data, error, pool["account_source"] = account("pool", pool["address"])
    labels = client.fetch_once("jup-program-labels", f"{JUP_HOSTS[0]}/swap/v1/program-id-to-label")
    via_jupiter = dig(pool, "jupiter_first_hop", "label") if pool["selected_by"] == "jupiter_route" else None
    pool.update(owner_program=owner, dex_label=via_jupiter or dig(labels.json, owner))
    fee = kind = None
    if owner == WHIRLPOOL_PROGRAM and is_account(data, "Whirlpool", 245):
        mints, vaults = keys(101, 181), keys(133, 213)
        tick_spacing, fee_tier_index, fee_rate = struct.unpack_from("<HHH", data, 41)
        fee, kind = fee_rate / 1e4, "static"
        if fee_tier_index != tick_spacing:
            kind = "base fee only: adaptive-fee pool, the fee charged can be higher"
        pool["liquidity_raw"], pool["sqrt_price_x64"] = (str(int.from_bytes(data[o:o + 16], "little")) for o in (49, 65))
    elif owner == RAYDIUM_CLMM_PROGRAM and is_account(data, "PoolState", 237):
        mints, vaults = keys(73, 105), keys(137, 169)
        config_owner, config, _, pool["fee_source"] = account("pool-config", *keys(9))
        # The config repeats the pool's tick spacing, which confirms both sets of offsets.
        if (config_owner == owner and is_account(config, "AmmConfig", 53)
                and struct.unpack_from("<H", config, 51) == struct.unpack_from("<H", data, 235)):
            fee, kind = struct.unpack_from("<I", config, 47)[0] / 1e4, "static"
    else:
        reason = error or f"parser not implemented for {pool['dex_label'] or owner}"
        return unknowns.check("pool_used", pool, ["dex_label", "pool_fee_pct", "reserves"], reason)
    if mint not in mints:
        return unknowns.check("pool_used", pool, ["pool_fee_pct", "reserves"], "pool mints do not include this token")
    pool.update(pool_fee_pct=fee, fee_kind=kind)
    unknowns.check("pool_used", pool, ["pool_fee_pct"], "AmmConfig could not be read or failed its checks")

    # One call returns both balances at the same slot, along with the mints needed to verify them.
    result, error, source = client.rpc(f"{symbol}-vaults", "getMultipleAccounts", [vaults, {"encoding": "jsonParsed"}])
    infos = [dig(v, "data", "parsed", "info") for v in dig(result, "value") or []]
    if [dig(i, "mint") for i in infos] != mints or any(dig(i, "owner") != pool["address"] for i in infos):
        return unknowns.add("pool_used.reserves", error or "vault mint or vault owner does not match the pool")
    sides = []
    for side_mint, vault, info in zip(mints, vaults, infos):
        raw, decimals = info["tokenAmount"]["amount"], info["tokenAmount"]["decimals"]
        ui, usd, basis = num(info["tokenAmount"]["uiAmountString"]), None, None
        if side_mint == mint and mult and mid:
            ui = int(raw) / 10 ** decimals * mult
            usd, basis = ui * mid, "ui_amount x CoinGecko price"
        elif side_mint == USDC:
            usd, basis = ui, "USDC at face value"
        sides.append({"mint": side_mint, "vault": vault, "raw_amount": raw, "decimals": decimals, "ui_amount": ui,
                      "usd": usd, "usd_basis": basis})
        unknowns.check(f"pool_used.reserves.{side_mint}", sides[-1], ["usd"], "no USD price captured for this token")
    pool["reserves"] = {"sides": sides, "slot": dig(result, "context", "slot"), "source": source,
                        "note": "Vault balances: includes uncollected fees and liquidity outside the current price range."}
    pool["reserves_usd"] = sum(s["usd"] for s in sides) if all(s["usd"] is not None for s in sides) else None


def proceeds(size, shares, q, pool):
    """Derived breakdown of one quote. The pool's fee counts only if the whole sale went through that pool."""
    if not q or not q["ok"]:
        return None
    exact, impact, fee, why = q["out_usdc"], q["price_impact_pct"], None, None
    back, lost = cents(exact), (size - exact) / size * 100
    if [h["amm_key"] for h in q["route"]] != [pool["address"]]:
        why = "the route is not a single hop through pool_used, so that pool's fee does not apply"
    elif pool["fee_kind"] != "static":
        why = pool["fee_kind"] or "pool fee unknown"
    else:
        fee = pool["pool_fee_pct"]
    if impact is None:
        why = "Jupiter did not report a price impact"
    other = None if why else lost - impact - fee
    return {"derived": True, "value_at_mid": size, "you_get_back": back, "you_get_back_exact": exact,
            "total_cost": cents(size - back), "pct_lost": lost, "realised_usd_per_share": exact / shares,
            "price_impact_pct": impact, "price_impact_source": "Jupiter priceImpactPct x 100, as reported",
            "fee_pct": fee, "spread_and_other_pct": other, "spread_and_other_reason": why}


def crosscheck(best, pooled, pool_address):
    b, p = best["out_usdc"], pooled["out_usdc"] if pooled else None
    out = {"best_route_out": b, "pool_route_out": p, "diff_pct": None, "within_2pct": None, "display_usd": None,
           "display_rule": "if mismatch show the lower number and say so"}
    if b and p:
        best_pools, pool_pools = ([h["amm_key"] for h in q["route"]] for q in (best, pooled))
        diff, same = (b - p) / p * 100, best_pools == pool_pools
        out.update(diff_pct=diff, within_2pct=abs(diff) <= 2, display_usd=cents(b if abs(diff) <= 2 else min(b, p)),
                   pool_route_uses_only_pool_used=pool_pools == [pool_address], same_route=same,
                   note="Both quotes used the same route, so agreement is not an independent check." if same
                   else "The two quotes used different routes.")
    return out


def friday_comparison(reference, shares, q):
    ref, exact = reference["reference_price"], q["out_usdc"]
    value = shares * ref if ref else None
    return {"derived": True, "reference_label": reference["label"],
            "reference_time_pt": reference.get("reference_time_pt") or reference.get("fetched_at_pt"),
            "friday_reference_price": ref, "friday_value_of_same_shares": value,
            "shares_per_100_at_friday_reference": 100 / ref if ref else None,
            "weekend_vs_friday_pct": (exact / value - 1) * 100 if ref and exact else None,
            "friday_100_after_weekend_sale": 100 / ref * (exact / shares) if ref and exact else None,
            "reason": REFERENCE_MISSING if not ref else None if exact else "no Jupiter sell quote"}


def capture_session_clock(client):
    """Pyth's US-equity session clock. Hours only: no Pyth price is fetched or used."""
    name, feed = PYTH_SESSION_FEED
    r = client.fetch(f"pyth-session-{name}", f"{PYTH_HERMES}/{feed}")
    hours = dig(r.json, "market_hours") if r.ok else None

    def when(unix):
        return datetime.fromtimestamp(unix, timezone.utc).astimezone(PT).isoformat() if num(unix) else None

    return {"note": f"Session clock only, from Pyth's {name} feed metadata. Not a price.", "feed": f"Equity.US.{name}/USD",
            "is_open": dig(hours, "is_open"), "next_open_pt": when(dig(hours, "next_open")),
            "next_close_pt": when(dig(hours, "next_close")), "schedule": dig(r.json, "attributes", "schedule"),
            "error": None if hours else r.why(), "source": r.source}


def sanity_flags(rec):
    mid, age = (rec["coingecko"][k] for k in ("mid_usd_per_ui_token", "age_seconds_at_fetch"))
    mult, gt = rec["token2022"]["effective_multiplier"], rec["geckoterminal"]["price_usd_per_raw_token"]
    live, friday = rec["underlying_live"]["jupiter"]["stock_price"], rec["friday_reference"]["reference_price"]
    values = {s["size_usd"]: s["best_route_quote"]["swap_usd_value"] for s in rec["sizes"]}
    return {"gt_raw_price_over_cg_price": gt / mid if gt and mid else None,
            "gt_raw_price_over_cg_price_times_multiplier": gt / (mid * mult) if gt and mid and mult else None,
            "cg_vs_live_stock_price_pct": (mid / live - 1) * 100 if mid and live else None,
            "live_stock_price_vs_friday_reference_pct": (live / friday - 1) * 100 if live and friday else None,
            "coingecko_age_seconds_at_fetch": age, "mint_matches_symbol": rec["token2022"]["mint_matches_symbol"],
            "coingecko_contract_matches_mint": rec["coingecko"]["contract_matches_mint"],
            "jupiter_swap_usd_value": [{"size_usd": size, "swap_usd_value": v,
                                        "within_2pct_of_size": abs(v / size - 1) <= 0.02 if v else None}
                                       for size, v in values.items()]}


def capture_token(client, args, symbol, rec):
    cg_id, mint = TOKENS[symbol]
    unknowns, sizes = rec["unknowns"], args.sizes
    print(f"Capturing {symbol} ...", file=sys.stderr)
    rec["friday_reference"] = (
        load_onchain_reference(args.onchain_reference, args.close_date, symbol, unknowns)
        if args.reference_source == "onchain" else
        load_reference(args.friday_dir, args.reference_run, args.close_date, symbol, mint, unknowns))
    rec["token2022"] = capture_mint(client, symbol, mint, unknowns)
    rec["geckoterminal"], gt_pools = capture_geckoterminal(client, symbol, mint, unknowns)
    rec["underlying_live"] = capture_underlying(client, symbol, mint, unknowns)
    rec["coingecko"] = capture_coingecko(client, symbol, cg_id, mint, unknowns)
    mid, mult = rec["coingecko"]["mid_usd_per_ui_token"], rec["token2022"]["effective_multiplier"]

    # The $100 quote picks the pool, so it goes first. Best-route quotes for all sizes run back to back.
    first, plans = 100.0 if 100.0 in sizes else sizes[0], {}
    if mid and mult:
        for size in sorted(sizes, key=lambda s: s != first):
            shares = size / mid
            raw_in = math.floor(shares / mult * 10 ** rec["token2022"]["decimals"])
            best = jupiter_quote(client, f"{symbol}-jup-best-{size:g}", mint, raw_in)
            rec["quote_time"] = rec["quote_time"] or {k: best["source"][k] for k in stamp()}
            plans[size] = shares, raw_in, best
    else:
        unknowns.add("sizes", "no quotes: the CoinGecko price or the on-chain multiplier is missing")
    rec["pool_used"] = pool = {"selection_size_usd": first, **dict.fromkeys((
        "selected_by", "address", "dex_label", "owner_program", "pool_fee_pct", "fee_kind", "reserves", "reserves_usd"))}
    try:
        select_pool(client, symbol, pool, mint, plans[first][2] if plans else None, gt_pools, unknowns)
        if pool["address"]:
            read_pool_onchain(client, symbol, pool, mint, mult, mid, unknowns)
    except Exception as exc:  # A pool-parsing surprise must not lose the quotes already captured.
        unknowns.add("pool_used", f"pool capture stopped early: {type(exc).__name__}: {exc}")

    for size in sizes if plans else []:
        shares, raw_in, best = plans[size]
        dex = pool["dex_label"]
        pooled = jupiter_quote(client, f"{symbol}-jup-pool-{size:g}", mint, raw_in, dex) if dex else None
        for name, q in (("best_route_quote", best), ("pool_route_quote", pooled)):
            if not q or not q["ok"]:
                unknowns.add(f"sizes.{size:g}.{name}", f"Jupiter returned no quote: {json.dumps(q['error'])}" if q
                             else "no Jupiter DEX label is known for pool_used")
        rec["sizes"].append({
            "size_usd": size, "shares_ui": shares, "raw_in": str(raw_in), "best_route_quote": best,
            "proceeds": proceeds(size, shares, best, pool), "pool_route_quote": pooled,
            "pool_route_proceeds": proceeds(size, shares, pooled, pool),
            "crosscheck": crosscheck(best, pooled, pool["address"]),
            "friday_comparison": friday_comparison(rec["friday_reference"], shares, best)})
    rec["sanity"] = sanity_flags(rec)


def rank_depth(rows):
    """Adds rank, excluded and reason to each row. Returns (rows deepest first with excluded ones last, thin pick)."""
    for row in rows:
        reasons = [f"{key} is unknown" if row[key] is None else f"{key} is ${row[key]:,.2f}, under ${low:,}"
                   for key, low in DEPTH_MIN_USD.items() if row[key] is None or row[key] < low]
        if not row["jupiter_route_100"]["ok"]:
            reasons.append(f"no route: {row['jupiter_route_100']['reason']}")
        row.update(rank=None, excluded=bool(reasons), reason="; ".join(reasons) or None, tie_note=None)
    rows = sorted(rows, key=lambda r: (r["excluded"], *(-(r[key] or 0) for key in DEPTH_MIN_USD)))
    eligible = [r for r in rows if not r["excluded"]]
    for rank, row in enumerate(eligible, 1):
        row["rank"] = rank
        if sum(r["total_reserve_in_usd"] == row["total_reserve_in_usd"] for r in eligible) > 1:
            row["tie_note"] = "reserve ties with another name, so 24h volume decides the order"
    return rows, next((r["symbol"] for r in reversed(eligible) if r["symbol"] != DEEP_PICK), None)


def capture_depth(client):
    """Scores every registry token, whatever --tokens says, so the thin name can be picked from live numbers."""
    print("Ranking depth for all six ...", file=sys.stderr)
    at, mints = stamp(), [mint for _, mint in TOKENS.values()]
    gt = client.fetch("depth-gt-tokens", f"{GT}/tokens/multi/{','.join(mints)}")
    totals = {dig(t, "attributes", "address"): dig(t, "attributes") for t in dig(gt.json, "data") or []}
    jup = jupiter_prices(client, "depth-jup-price", mints)
    accounts, rpc_error, rpc_source = client.rpc("depth-mints", "getMultipleAccounts", [mints, {"encoding": "jsonParsed"}])
    cg = client.fetch("depth-cg-price", f"{CG}/simple/price?ids={','.join(i for i, _ in TOKENS.values())}"
                                        "&vs_currencies=usd&precision=full")
    rows = []
    for i, (symbol, (cg_id, mint)) in enumerate(TOKENS.items()):
        route = {"ok": False, "raw_in": None, "out_usdc": None, "reason": None, "source": None}
        try:
            mid, info = num(dig(cg.json, cg_id, "usd")), dig(accounts, "value", i, "data", "parsed", "info")
            mult = scaled_ui_amount(info)[3] if info else None
            if mid and mult:
                raw_in = math.floor(100 / mid / mult * 10 ** info["decimals"])
                q = jupiter_quote(client, f"{symbol}-depth-jup-100", mint, raw_in)
                route.update(ok=q["ok"], raw_in=str(raw_in), out_usdc=q["out_usdc"], source=q["source"],
                             reason=None if q["ok"] else json.dumps(q["error"]))
            else:
                route["reason"] = "cannot size $100, " + (f"no CoinGecko price: {cg.why()}" if not mid else
                                                          f"no on-chain multiplier: {rpc_error or 'not in the mint account'}")
        except Exception as exc:  # One odd mint must not lose the ranking.
            route["reason"] = f"route check stopped early: {type(exc).__name__}: {exc}"
        total = totals.get(mint)
        rows.append({"symbol": symbol, "mint": mint, "total_reserve_in_usd": num(dig(total, "total_reserve_in_usd")),
                     "volume_usd_h24": num(dig(total, "volume_usd", "h24")),
                     "jupiter_liquidity_usd": num(dig(jup.json, mint, "liquidity")), "jupiter_route_100": route})
    ranked, thin = rank_depth(rows)
    errors = {"geckoterminal": None if gt.ok else gt.why(), "jupiter_price": None if jup.ok else jup.why(),
              "coingecko": None if cg.ok else cg.why(), "mints": rpc_error}
    return {**at, "rule": DEPTH_RULE, "deep_pick": DEEP_PICK, "thin_pick": thin, "thin_pick_fallback": THIN_FALLBACK,
            "thin_pick_reason": "smallest reserve among the eligible names" if thin else
            f"no eligible name other than {DEEP_PICK}, and {THIN_FALLBACK} is excluded too",
            "thresholds": {**DEPTH_MIN_USD, "note": "USD. A value below this counts as near-zero. $1,000 is our judgement: "
                                                    "ten times a $100 sale."},
            "ranked": ranked, "errors": errors,
            "sources": {"geckoterminal": gt.source, "jupiter_price": jup.source, "coingecko": cg.source, "mints": rpc_source}}


def print_table(out):
    def usd(value):
        return "unknown" if value is None else f"${value:,.2f}"

    def pct(value):
        return "unknown" if value is None else f"{value:+.2f}%"

    print(f"\nSunday Price capture, quoted {dig(out, 'quote_time', 'captured_at_pt_label') or 'never (no quote)'}")
    for t in out["tokens"]:
        ref, pool, live = t.get("friday_reference") or {}, t.get("pool_used") or {}, t.get("underlying_live")
        print(f"\n{t['symbol']}{'' if dig(t, 'token2022', 'mint_matches_symbol') else '  MINT NOT VERIFIED'}")
        if not ref.get("reference_price"):
            shown = f"{REFERENCE_MISSING} ({ref.get('reason')})"
        elif ref.get("reference_time_pt"):
            shown = (f"{usd(ref['reference_price'])}, candle {ref['reference_time_label']} "
                     f"(raw {ref['close_usd_per_raw_token']} / multiplier {ref['multiplier_used']}), pool {ref['pool']}")
        else:
            shown = f"{usd(ref['reference_price'])}, fetched {ref['fetched_at_pt']}, dated {ref['stock_updated_at']}"
        print(f"  {ref.get('label', ONCHAIN_LABEL)}: {shown}")
        print(f"  Live stock {usd(dig(live, 'jupiter', 'stock_price'))} ({dig(live, 'xstocks', 'current_period')}), CoinGecko "
              f"{usd(dig(t, 'coingecko', 'mid_usd_per_ui_token'))}, multiplier {dig(t, 'token2022', 'effective_multiplier')}")
        fee = "unknown" if pool.get("pool_fee_pct") is None else f"{pool['pool_fee_pct']:g}% ({pool['fee_kind']})"
        print(f"  Pool: {pool.get('dex_label')} {pool.get('address')} via {pool.get('selected_by')}")
        print(f"        fee {fee}, vaults {usd(pool.get('reserves_usd'))}")
        print(f"  {'Sell':>8} {'Get back':>10} {'Lost':>8} {'Pool route':>11} {'In 2%':>6} {'Vs Friday':>10} {'Friday $100':>12}")
        for s in t["sizes"]:
            check, friday = s["crosscheck"], s["friday_comparison"]
            within = {True: "yes", False: "NO", None: "?"}[check["within_2pct"]]
            print(f"  {usd(s['size_usd']):>8} {usd(dig(s, 'proceeds', 'you_get_back')):>10} "
                  f"{pct(dig(s, 'proceeds', 'pct_lost')):>8} {usd(check['pool_route_out']):>11} {within:>6} "
                  f"{pct(friday['weekend_vs_friday_pct']):>10} {usd(friday['friday_100_after_weekend_sale']):>12}")
        for u in t["unknowns"]:
            print(f"  unknown: {u['field']}: {u['reason'][:140]}")
    depth = out["depth_ranking"]
    print(f"\nDepth ranking, deepest first, {depth['captured_at_pt_label']}")
    print(f"  {'Rank':>4} {'Name':<6} {'GT reserve':>15} {'24h volume':>15} {'Jup liquidity':>15} {'$100 route':>11}")
    for r in depth["ranked"]:
        print(f"  {r['rank'] or '-':>4} {r['symbol']:<6} {usd(r['total_reserve_in_usd']):>15} {usd(r['volume_usd_h24']):>15} "
              f"{usd(r['jupiter_liquidity_usd']):>15} {'yes' if r['jupiter_route_100']['ok'] else 'no route':>11}"
              + (f"  excluded: {r['reason'][:140]}" if r["excluded"] else ""))
    print(f"  Deep pick {depth['deep_pick']}, thin pick {depth['thin_pick'] or 'none'} ({depth['thin_pick_reason']})")
    clock_ = out.get("session_clock") or {}
    print(f"\nPyth session clock (hours only): open now {clock_.get('is_open')}, next open {clock_.get('next_open_pt')}")
    print("\n" + "\n".join(out["attributions"]))


def self_test():
    """Offline check of the Friday window and the depth picks, on made-up rows in a temporary folder."""
    day, mint = date(2026, 12, 4), TOKENS["NVDAx"][1]

    def pick(*times, run=None, folder="snap", **changes):
        with tempfile.TemporaryDirectory() as tmp:
            snap, lines = Path(tmp, folder), []
            snap.mkdir()
            for i, at in enumerate(times):
                # The stock clock is an hour early on purpose: it must not decide anything.
                lines.append(json.dumps({
                    "ticker": "NVDAx", "source": "jupiter-price-v3", "status": "ok", "run": at, "raw_file": f"{i}.json",
                    "stock_price": 100.0 + i, "stock_updated_at": "2026-12-04T20:00:00Z", "fetched_at_utc": None,
                    "fetched_at_pt": f"2026-12-04T{at}-08:00", **changes}))
                (snap / f"{i}.json").write_text(json.dumps({mint: {"stockData": {"price": 100.0 + i}}}), encoding="utf-8")
            (snap / "index.jsonl").write_text("\n".join(lines), encoding="utf-8")
            ref = load_reference(snap, run, day, "NVDAx", mint, Unknowns())
            return ref["status"] if ref["reference_price"] is None else ref["run"], dig(ref, "first_run_after_close", "run")

    def thin(**reserves):
        ranked, name = rank_depth([{"symbol": s, "total_reserve_in_usd": r, "volume_usd_h24": 5e4,
                                    "jupiter_route_100": {"ok": True}} for s, r in reserves.items()])
        return name, [r["symbol"] for r in ranked]

    every, gone = ["12:54:59", "12:55:00", "12:59:03", "13:00:00", "13:00:01"], REFERENCE_MISSING
    cases = [
        ("all five rows", pick(*every), ("13:00:00", "13:00:01")),
        ("without 13:00:00", pick(*every[:3], every[4]), ("12:59:03", "13:00:01")),
        ("only 12:55:00 inside", pick(*every[:2], every[4]), ("12:55:00", "13:00:01")),
        ("only 12:54:59 and 13:00:01", pick(every[0], every[4]), (gone, "13:00:01")),
        ("a fraction past 13:00:00", pick("13:00:00.001"), (gone, "13:00:00.001")),
        ("--reference-run inside", pick(*every, run="12:55:00"), ("12:55:00", "13:00:01")),
        ("--reference-run after the close", pick(*every, run="13:00:01"), (gone, "13:00:01")),
        ("--reference-run too early", pick(*every, run="12:54:59"), (gone, "13:00:01")),
        ("price differs from the raw file", pick("12:59:03", stock_price=1.0), (gone, None)),
        ("status not ok", pick("12:59:03", status=gone), (gone, None)),
        ("no stock_updated_at", pick("12:59:03", stock_updated_at=None), ("12:59:03", None)),
        ("another date", pick("12:59:03", fetched_at_pt="2026-12-03T12:59:03-08:00"), (gone, None)),
        ("_test folder", pick("12:59:03", folder="_test-x"), (gone, None)),
        ("thinnest eligible beats AAPLx", thin(NVDAx=9e6, AAPLx=4e5, CRCLx=3e5), ("CRCLx", ["NVDAx", "AAPLx", "CRCLx"])),
        ("dead names cannot be thin", thin(NVDAx=9e6, CRCLx=999.0, QQQx=None, AAPLx=4e5),
         ("AAPLx", ["NVDAx", "AAPLx", "CRCLx", "QQQx"])),
        ("NVDAx is never the thin pick", thin(SPYx=9e6, NVDAx=4e5), ("SPYx", ["SPYx", "NVDAx"])),
        ("nothing eligible", thin(NVDAx=9e6, AAPLx=0.0), (None, ["NVDAx", "AAPLx"])),
        ("_late-after-window folder, even inside the window", pick("12:59:03", folder="_late-after-window"), (gone, None)),
        ("the real _late-after-window snapshot", load_reference(HERE.parent / "friday-snapshot" / "_late-after-window", None,
                                                                day, "NVDAx", mint, Unknowns())["status"], gone)]
    cases += onchain_self_test(day)
    for name, got, want in cases:
        print(f"{'ok  ' if got == want else 'FAIL'} {name}: {got}" + ("" if got == want else f", expected {want}"))
    return int(any(got != want for _, got, want in cases))


def onchain_self_test(day):
    """Cases for the on-chain reference, on temporary copies. The real files are only read."""
    real = json.loads(ONCHAIN_DEFAULT.read_text(encoding="utf-8"))
    expected = {"NVDAx": 138.98144795625424, "SPYx": 729.4250531988899, "CRCLx": 44.6504707045553,
                "TSLAx": 408.8627601450294, "QQQx": 656.088600113231, "AAPLx": 345.5436194770065}
    v1 = ONCHAIN_DEFAULT.with_name("onchain-reference.v1.json")

    def saved_responses(where):
        """Stand-ins for the saved GeckoTerminal no-fill responses, which are deleted within 24 hours (CoinGecko's
        hackathon rule): each name's reference candle, plus NVDAx's traded 12:58 and 13:00 minutes."""
        (where / "raw").mkdir()
        for s, r in real.items():
            opened = int(datetime.fromisoformat(r["candle_open_utc"].replace("Z", "+00:00")).timestamp())
            candles = [[opened, r["open"], r["high"], r["low"], r["close"], r["volume_usd"]]]
            if s == "NVDAx":
                candles += [[opened - 60, None, None, None, 138.8390827671676, 8581.146716046382],
                            [opened + 60, None, None, None, nvda_1300["close"], nvda_1300["volume_usd"]]]
            body = {"data": {"attributes": {"ohlcv_list": sorted(candles, reverse=True)}}}
            (where / "raw" / f"{s}__gt-ohlcv-minute-nofill.json").write_text(json.dumps(body), encoding="utf-8")
            (where / "raw" / f"{s}__gt-ohlcv-minute-nofill.url").write_text(f"{GT}/pools/{r['pool']}/ohlcv/minute\n")

    def run(data, symbol="NVDAx", folder="ref", raw=True, name="reference.json"):
        """(status, price, label, time label) for `symbol`; with raw=True, stand-in saved responses sit next to it."""
        with tempfile.TemporaryDirectory() as tmp:
            where = Path(tmp, folder)
            where.mkdir()
            if raw:
                saved_responses(where)
            (where / name).write_text(json.dumps(data), encoding="utf-8")
            ref = load_onchain_reference(where / name, day, symbol, Unknowns())
            return ref["status"], ref["reference_price"], ref["label"], ref["reference_time_label"]

    def row(minute, **changes):
        """NVDAx's real row moved to another candle minute, with no saved response to check against."""
        at = datetime(2026, 12, 4, 12, 0, tzinfo=PT) + timedelta(minutes=minute)
        return {**real, "NVDAx": {**real["NVDAx"], "candle_open_pt": at.isoformat(),
                                  "candle_open_utc": at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), **changes}}

    def edited(symbol, **changes):
        return {**real, symbol: {**real[symbol], **changes}}

    nvda, gone = expected["NVDAx"], REFERENCE_MISSING
    ok = ("ok", nvda, ONCHAIN_LABEL, "12:59 PM PT")
    nvda_1300 = {"close": 138.4303492900866, "price_used": 138.4303492900866, "volume_usd": 12295.83128927198}
    nvda_1300["price_usd_per_ui_share"] = nvda_1300["close"] / real["NVDAx"]["multiplier_used"]
    cases = [
        ("on-chain: NVDAx in-window candle, exact label, raw / multiplier", run(real), ok),
        ("on-chain: UI price is raw close / multiplier",
         real["NVDAx"]["close"] / real["NVDAx"]["multiplier_used"] == nvda, True),
        ("on-chain: all six match the adopted UI prices",
         {s: run(real, s)[:2] for s in expected}, {s: ("ok", p) for s, p in expected.items()}),
        ("on-chain: 12:55 open (first minute in the window)", run(row(55), raw=False)[0], "ok"),
        ("on-chain: 12:59 open (last minute in the window)", run(row(59), raw=False)[0], "ok"),
        ("on-chain: 13:00:00 open is rejected", run(row(60), raw=False)[:2], (gone, None)),
        ("on-chain: real 13:00 candle with its saved values is rejected", run(row(60, **nvda_1300))[:2], (gone, None)),
        ("on-chain: 12:54 open is rejected (outside 5 minutes)", run(row(54), raw=False)[:2], (gone, None)),
        ("on-chain: 12:59:30 open is rejected", run(row(59.5), raw=False)[:2], (gone, None)),
        ("on-chain: Thursday 12:59 is rejected", run(row(59 - 24 * 60), raw=False)[:2], (gone, None)),
        ("on-chain: name with no row", run({k: v for k, v in real.items() if k != "NVDAx"})[:2], (gone, None)),
        ("on-chain: status not ok", run(edited("NVDAx", status=gone))[:2], (gone, None)),
        ("on-chain: zero volume (empty interval)", run(edited("NVDAx", volume_usd=0), raw=False)[:2], (gone, None)),
        ("on-chain: UI price is not raw / multiplier", run(edited("NVDAx", price_usd_per_ui_share=139.0))[:2], (gone, None)),
        ("on-chain: close edited away from the saved response",
         run(edited("NVDAx", close=140.0, price_used=140.0, price_usd_per_ui_share=140.0 / 1.0028200945446666))[:2],
         (gone, None)),
        ("on-chain: an earlier minute when a later traded one exists", run(row(58, close=138.8390827671676,
         price_used=138.8390827671676, volume_usd=8581.146716046382,
         price_usd_per_ui_share=138.8390827671676 / 1.0028200945446666))[:2], (gone, None)),
        ("on-chain: file under _late-after-window", run(real, folder="_late-after-window")[:2], (gone, None)),
        ("on-chain: file under _test", run(real, folder="_test-x")[:2], (gone, None))]
    if v1.is_file():
        data = json.loads(v1.read_text(encoding="utf-8"))
        filled = {**data, "tickers": {**data["tickers"], "NVDAx": {
            **data["tickers"]["NVDAx"], "candle": {**data["tickers"]["NVDAx"]["candle"], "forward_filled": True}}}}
        cases += [
            ("v1 file: all six give the same prices", {s: run(data, s, name=v1.name)[:2] for s in expected},
             {s: ("ok", p) for s, p in expected.items()}),
            ("v1 file: label is exact", data["label"], ONCHAIN_LABEL),
            ("v1 file: forward-filled candle is rejected", run(filled, name=v1.name)[:2], (gone, None))]
    return cases


def parse_args():
    def tokens(text):
        by_lower = {name.lower(): name for name in TOKENS}
        names = list(TOKENS) if text == "all" else [by_lower.get(x.strip().lower()) for x in text.split(",")]
        if None in names:
            raise argparse.ArgumentTypeError(f"choose from {', '.join(TOKENS)}, or all")
        return list(dict.fromkeys(names))

    def sizes(text):
        values = [num(x) or 0 for x in text.split(",")]
        if min(values) <= 0:
            raise argparse.ArgumentTypeError("sizes must be positive dollar amounts")
        return list(dict.fromkeys(values))

    def friday(text):
        day = date.fromisoformat(text)
        if day.weekday() != 4:
            raise argparse.ArgumentTypeError(f"{day} is not a Friday, so the reference label would be false")
        return day

    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--tokens", type=tokens, default="NVDAx,AAPLx", help="comma-separated, or all")
    p.add_argument("--sizes", type=sizes, default="100,50,500", help="dollar sizes to sell")
    p.add_argument("--close-date", type=friday, default="2026-12-04", help="Friday of the reference, YYYY-MM-DD")
    p.add_argument("--reference-source", choices=("onchain", "snapshot"), default="onchain",
                   help="onchain: the GeckoTerminal candle file (default). snapshot: our Jupiter snapshots")
    p.add_argument("--onchain-reference", type=Path, default=ONCHAIN_DEFAULT,
                   help="data/friday-backfill/reference.json, or an onchain-reference/v1 file")
    p.add_argument("--reference-run", help="snapshot source only: run stamp, or path to its run-*.json")
    p.add_argument("--friday-dir", type=Path, default=HERE.parent / "friday-snapshot", help="snapshot source only")
    p.add_argument("--out-dir", type=Path, default=HERE / "captures")
    p.add_argument("--self-test", action="store_true", help="check the Friday rules and depth picks offline, then exit")
    args = p.parse_args()
    if args.reference_run:
        run = Path(args.reference_run)
        if run.is_file():
            args.friday_dir = run.parent
        args.reference_run = run.name.removeprefix("run-").removesuffix(".json")
        if args.reference_source != "snapshot":
            p.error("--reference-run needs --reference-source snapshot")
    for path in (args.friday_dir, args.onchain_reference):
        if refused_path(path.resolve()):
            p.error(f"{path}: _test folders hold trial runs and _late holds the 1:36 PM PT after-window snapshot; "
                    "neither can supply the Friday reference")
    return args


def main():
    args, started = parse_args(), datetime.now(timezone.utc)
    if args.self_test:
        return self_test()
    run_id = started.strftime("%Y%m%dT%H%M%SZ")
    raw_dir = args.out_dir / f"{run_id}-raw"
    raw_dir.mkdir(parents=True)
    client = Client(raw_dir, os.environ.get("SOLANA_RPC_URL") or PUBLIC_RPC, os.environ.get("COINGECKO_API_KEY"))
    out = {"script_version": VERSION, "argv": sys.argv[1:], **stamp(started), "quote_time": None,
           "coingecko_key_used": bool(client.cg_key), "rpc": client.rpc_shown, "raw_dir": raw_dir.name,
           "reference_source": args.reference_source,
           "onchain_reference": str(args.onchain_reference) if args.reference_source == "onchain" else None,
           "attributions": [CREDIT, GT_CREDIT], "formulas": FORMULAS, "tokens": []}
    try:
        out["session_clock"] = capture_session_clock(client)
    except Exception as exc:  # The clock is context; it must not cost the capture.
        out["session_clock"] = {"error": f"{type(exc).__name__}: {exc}"}
    for symbol in args.tokens:
        rec = {"symbol": symbol, "mint": TOKENS[symbol][1], **stamp(), "quote_time": None, "sizes": [],
               "unknowns": Unknowns()}
        out["tokens"].append(rec)
        try:
            capture_token(client, args, symbol, rec)
        except Exception as exc:  # One token's surprise must not lose the other token's capture.
            rec["unknowns"].add("*", f"capture stopped early: {type(exc).__name__}: {exc}")
        out["quote_time"] = out["quote_time"] or rec["quote_time"]
    out["depth_ranking"] = capture_depth(client)

    path = args.out_dir / f"{run_id}.json"
    path.write_text(client.scrub(json.dumps(out, indent=2, allow_nan=False)) + "\n", encoding="utf-8")
    shutil.copyfile(path, args.out_dir / "latest.json")
    (raw_dir / "index.json").write_text(client.scrub(json.dumps(client.index, indent=2)) + "\n", encoding="utf-8")
    print_table(out)
    print(f"Wrote {path}")
    return 0 if all(dig(t, "coingecko", "mid_usd_per_ui_token") and any(s["best_route_quote"]["ok"] for s in t["sizes"])
                    for t in out["tokens"]) else 1


if __name__ == "__main__":
    sys.exit(main())
