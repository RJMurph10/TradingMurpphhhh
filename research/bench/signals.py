"""Factors and the composite score. Everything here looks only at data up to the
scoring date: rolling windows end on that date, and fundamentals count only from
their 'available' date.
"""
import numpy as np
import pandas as pd

from .config import UniverseRules

TD_MONTH, TD_6M, TD_YEAR = 21, 126, 252
BENCHMARKS = {"SPY"}  # fetched for comparison, never ranked or held

FACTOR_NAMES = {
    "mom_12_1": "12-month momentum (skipping the last month)",
    "mom_6_1": "6-month momentum (skipping the last month)",
    "trend_200": "distance above the 200-day average",
    "low_vol": "calm price moves (low 3-month volatility)",
    "growth": "revenue growth vs a year earlier",
    "profit": "net profit margin",
}


class Precomputed:
    """Causal rolling statistics over the whole panel, computed once."""

    def __init__(self, p: dict[str, pd.DataFrame]):
        close, dv = p["close"], p["dv"]
        self.close = close
        self.open = p["open"]
        self.dv_med = dv.rolling(63, min_periods=40).median()
        self.count = close.notna().rolling(TD_YEAR + TD_MONTH, min_periods=1).sum()
        rets = close.pct_change(fill_method=None)
        self.vol63 = rets.rolling(63, min_periods=40).std()
        self.ma200 = close.rolling(200, min_periods=180).mean()
        self.mom_12_1 = close.shift(TD_MONTH) / close.shift(TD_YEAR) - 1
        self.mom_6_1 = close.shift(TD_MONTH) / close.shift(TD_6M) - 1


def universe(pc: Precomputed, d: pd.Timestamp, rules: UniverseRules) -> pd.Index:
    price = pc.close.loc[d]
    dv = pc.dv_med.loc[d]
    hist = pc.count.loc[d]
    ok = ~price.index.isin(list(BENCHMARKS)) & (price >= rules.min_price) & (dv >= rules.min_dollar_volume) & (hist >= rules.min_history_days)
    names = dv[ok].sort_values(ascending=False).index[: rules.max_names]
    return pd.Index(names)


def fundamentals_asof(fund: pd.DataFrame | None, d: pd.Timestamp) -> pd.DataFrame:
    """growth and profit per symbol using only numbers public by date d."""
    if fund is None or fund.empty:
        return pd.DataFrame(columns=["growth", "profit"])
    f = fund[fund["available"] <= d]
    if f.empty:
        return pd.DataFrame(columns=["growth", "profit"])
    rev = f[f["metric"] == "revenue"].sort_values("period_end")
    ni = f[f["metric"] == "net_income"].sort_values("period_end")
    latest = rev.groupby("symbol").tail(1).set_index("symbol")
    out = pd.DataFrame(index=latest.index)
    # revenue for the same quarter a year earlier (period end 350-380 days before)
    prior = rev.merge(latest[["period_end"]].rename(columns={"period_end": "latest_end"}),
                      left_on="symbol", right_index=True)
    gap = (prior["latest_end"] - prior["period_end"]).dt.days
    prior = prior[(gap >= 350) & (gap <= 380)].groupby("symbol").tail(1).set_index("symbol")
    base = prior["value"].reindex(out.index)
    cur = latest["value"]
    out["growth"] = np.where(base > 0, cur / base - 1, np.nan)
    ni_latest = ni.groupby("symbol").tail(1).set_index("symbol")
    same_q = ni_latest["period_end"].reindex(out.index) == latest["period_end"]
    margin = ni_latest["value"].reindex(out.index) / cur.where(cur > 0)
    out["profit"] = margin.where(same_q)
    # ignore stale numbers (no new quarter in over 200 days)
    stale = (d - latest["period_end"]).dt.days > 200
    out.loc[stale, ["growth", "profit"]] = np.nan
    return out


def factors(pc: Precomputed, d: pd.Timestamp, names: pd.Index, fund: pd.DataFrame | None = None) -> pd.DataFrame:
    df = pd.DataFrame(index=names)
    df["mom_12_1"] = pc.mom_12_1.loc[d, names]
    df["mom_6_1"] = pc.mom_6_1.loc[d, names]
    df["trend_200"] = pc.close.loc[d, names] / pc.ma200.loc[d, names] - 1
    df["low_vol"] = -pc.vol63.loc[d, names]
    fa = fundamentals_asof(fund, d)
    for c in ("growth", "profit"):
        df[c] = fa[c].reindex(names) if c in fa else np.nan
    # winsorize growth: one-off revenue jumps from acquisitions should not dominate
    df["growth"] = df["growth"].clip(-0.9, 3.0)
    return df


def composite(f: pd.DataFrame, weights: dict) -> pd.Series:
    """Weighted average of percentile ranks (0 worst .. 1 best).

    A stock missing a factor is scored on the factors it has, reweighted, so a
    company without SEC numbers is not pushed to the top or bottom by default.
    """
    ranks = f[list(weights)].rank(pct=True)
    w = pd.Series(weights, dtype=float)
    have = ranks.notna()
    num = (ranks.fillna(0) * w).sum(axis=1)
    den = (have * w).sum(axis=1)
    return (num / den.replace(0, np.nan)).rename("score")
