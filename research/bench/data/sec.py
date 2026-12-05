"""SEC EDGAR "frames": one request returns one number (say, quarterly revenue)
for every US filer for one quarter. Free; SEC asks for a contact User-Agent and
at most 10 requests a second.

Point in time: frames carry the quarter's end date but not the filing date, so a
number counts as known only AVAILABLE_LAG_DAYS after the quarter ends. Companies
must file a 10-Q within 40-45 days, so 60 days is a cautious lag.
"""
import time
from datetime import date

import pandas as pd
import requests

FRAMES = "https://data.sec.gov/api/xbrl/frames/us-gaap/{concept}/{unit}/CY{y}Q{q}.json"
TICKERS = "https://www.sec.gov/files/company_tickers.json"
AVAILABLE_LAG_DAYS = 60
# Companies tag revenue under different names; the first one found per company and quarter wins.
CONCEPTS = {
    "revenue": ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"],
    "net_income": ["NetIncomeLoss"],
}


def quarters(start_year=2014, today=None):
    today = today or date.today()
    for y in range(start_year, today.year + 1):
        for q in range(1, 5):
            end_month = q * 3
            if date(y, end_month, 28) < today:
                yield y, q


def _get(session, url, ua):
    for attempt in range(5):
        time.sleep(0.15)  # well under 10 a second
        r = session.get(url, headers={"User-Agent": ua, "Accept-Encoding": "gzip"}, timeout=60)
        if r.status_code == 404:
            return None
        if r.status_code in (429, 503):
            time.sleep(2 ** attempt)
            continue
        r.raise_for_status()
        return r.json()
    return None


def ticker_map(session, ua) -> pd.DataFrame:
    js = _get(session, TICKERS, ua) or {}
    df = pd.DataFrame(js.values())
    return df.rename(columns={"cik_str": "cik", "ticker": "symbol"})[["cik", "symbol"]]


def frames_to_rows(js: dict, metric: str, concept: str) -> pd.DataFrame:
    data = (js or {}).get("data") or []
    df = pd.DataFrame(data)
    if df.empty:
        return df
    df = df[["cik", "end", "val"]].copy()
    df["metric"], df["concept"] = metric, concept
    return df


def build(rows: pd.DataFrame, tickers: pd.DataFrame) -> pd.DataFrame:
    """One value per company, metric and quarter, with the date it counts as public."""
    if rows.empty:
        return pd.DataFrame(columns=["symbol", "metric", "period_end", "available", "value"])
    order = {c: i for cs in CONCEPTS.values() for i, c in enumerate(cs)}
    rows = rows.assign(rank=rows["concept"].map(order)).sort_values("rank")
    rows = rows.drop_duplicates(["cik", "metric", "end"])
    out = rows.merge(tickers, on="cik", how="inner")
    out["period_end"] = pd.to_datetime(out["end"])
    out["available"] = out["period_end"] + pd.Timedelta(days=AVAILABLE_LAG_DAYS)
    out = out.rename(columns={"val": "value"})
    return out[["symbol", "metric", "period_end", "available", "value"]].reset_index(drop=True)


def fetch(ua: str, start_year=2014, session=None, log=print) -> pd.DataFrame:
    s = session or requests.Session()
    tickers = ticker_map(s, ua)
    parts = []
    for metric, concepts in CONCEPTS.items():
        for concept in concepts:
            for y, q in quarters(start_year):
                js = _get(s, FRAMES.format(concept=concept, unit="USD", y=y, q=q), ua)
                parts.append(frames_to_rows(js, metric, concept))
            if log:
                log(f"sec: {metric} / {concept} done")
    rows = pd.concat([p for p in parts if not p.empty], ignore_index=True) if parts else pd.DataFrame()
    return build(rows, tickers)
