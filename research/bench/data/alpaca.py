"""Alpaca free plan: the stock list (active AND delisted) and daily bars since 2016.

Bars are split- and dividend-adjusted (adjustment=all), consolidated feed (sip),
ending yesterday so the free plan's 15-minute delay never applies.
"""
import re
import time
from datetime import date, timedelta

import pandas as pd
import requests

TRADING = "https://paper-api.alpaca.markets/v2/assets"
BARS = "https://data.alpaca.markets/v2/stocks/bars"
EXCHANGES = {"NYSE", "NASDAQ", "AMEX", "ARCA", "BATS"}
# Funds and products that are not operating companies. Leveraged ETFs in particular
# would dominate any momentum ranking without being stocks.
NOT_A_COMPANY = re.compile(
    r"\b(?:ETF|ETN|FUND|TRUST UNITS|ISHARES|SPDR|PROSHARES|DIREXION|INVESCO QQQ|VANGUARD|"
    r"WARRANT|RIGHTS?|UNITS?|PREFERRED|DEPOSITARY SHARES REPRESENTING|NOTES DUE|ACQUISITION CORP)\b",
    re.I,
)
PLAIN_TICKER = re.compile(r"^[A-Z]{1,5}(\.[A-Z])?$")


class RateLimiter:
    def __init__(self, per_minute: int = 180):
        self.gap = 60.0 / per_minute
        self.last = 0.0

    def wait(self):
        now = time.monotonic()
        if now - self.last < self.gap:
            time.sleep(self.gap - (now - self.last))
        self.last = time.monotonic()


def _headers(keys):
    return {"APCA-API-KEY-ID": keys[0], "APCA-API-SECRET-KEY": keys[1]}


def _get(session, url, params, keys, limiter, tries=5):
    for attempt in range(tries):
        limiter.wait()
        r = session.get(url, params=params, headers=_headers(keys), timeout=60)
        if r.status_code == 429 or r.status_code >= 500:
            time.sleep(2 ** attempt)
            continue
        r.raise_for_status()
        return r.json()
    r.raise_for_status()


def filter_assets(raw: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(raw)
    if df.empty:
        return pd.DataFrame(columns=["symbol", "name", "exchange", "status"])
    df["name"] = df["name"].fillna("")
    keep = (
        df["exchange"].isin(EXCHANGES)
        & df["symbol"].str.match(PLAIN_TICKER)
        & ~df["name"].str.contains(NOT_A_COMPANY)
    )
    return df.loc[keep, ["symbol", "name", "exchange", "status"]].drop_duplicates("symbol").reset_index(drop=True)


def fetch_assets(keys, session=None, limiter=None) -> pd.DataFrame:
    s, lim = session or requests.Session(), limiter or RateLimiter()
    raw = []
    for status in ("active", "inactive"):
        raw += _get(s, TRADING, {"status": status, "asset_class": "us_equity"}, keys, lim)
    return filter_assets(raw)


def fetch_bars(symbols, keys, start="2016-01-01", end=None, session=None, limiter=None, chunk=50, log=print):
    s, lim = session or requests.Session(), limiter or RateLimiter()
    end = end or (date.today() - timedelta(days=1)).isoformat()
    frames = []
    symbols = list(symbols)
    for i in range(0, len(symbols), chunk):
        part = symbols[i : i + chunk]
        params = {"symbols": ",".join(part), "timeframe": "1Day", "start": start, "end": end,
                  "adjustment": "all", "feed": "sip", "limit": 10000}
        rows = []
        while True:
            js = _get(s, BARS, params, keys, lim)
            for sym, bars in (js.get("bars") or {}).items():
                for b in bars:
                    rows.append((b["t"][:10], sym, b["o"], b["h"], b["l"], b["c"], b["v"]))
            tok = js.get("next_page_token")
            if not tok:
                break
            params["page_token"] = tok
        if rows:
            frames.append(pd.DataFrame(rows, columns=["date", "symbol", "open", "high", "low", "close", "volume"]))
        if log and (i // chunk) % 20 == 0:
            log(f"bars: {min(i + chunk, len(symbols))} of {len(symbols)} symbols")
    if not frames:
        return pd.DataFrame(columns=["date", "symbol", "open", "high", "low", "close", "volume"])
    out = pd.concat(frames, ignore_index=True)
    for c in ("open", "high", "low", "close"):
        out[c] = out[c].astype("float32")
    out["volume"] = out["volume"].astype("float64")
    return out
