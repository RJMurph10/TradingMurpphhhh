"""Performance numbers, including a Sharpe ratio discounted for how many ideas were tried."""
import math
from statistics import NormalDist

import numpy as np
import pandas as pd

N = NormalDist()
EULER = 0.5772156649


def summary(r: pd.Series, per_year: float) -> dict:
    r = r.dropna()
    if r.empty:
        return {}
    wealth = (1 + r).cumprod()
    years = len(r) / per_year
    cagr = wealth.iloc[-1] ** (1 / years) - 1 if years > 0 else np.nan
    vol = r.std(ddof=1) * math.sqrt(per_year)
    sharpe = r.mean() / r.std(ddof=1) * math.sqrt(per_year) if r.std(ddof=1) > 0 else np.nan
    dd = (wealth / wealth.cummax() - 1).min()
    return {
        "periods": int(len(r)),
        "start": str(r.index[0])[:10],
        "end": str(r.index[-1])[:10],
        "cagr": float(cagr),
        "vol": float(vol),
        "sharpe": float(sharpe),
        "max_drawdown": float(dd),
        "hit_rate": float((r > 0).mean()),
        "total_return": float(wealth.iloc[-1] - 1),
    }


def by_year(r: pd.Series) -> pd.Series:
    r = r.dropna()
    return (1 + r).groupby(pd.DatetimeIndex(r.index).year).prod() - 1


def deflated_sharpe(r: pd.Series, trial_sharpes: list[float]) -> float:
    """Probability the best of N tried strategies has a true Sharpe above zero
    (Bailey and Lopez de Prado, 2014). Per-period Sharpe ratios throughout."""
    r = r.dropna()
    t = len(r)
    if t < 12 or r.std(ddof=1) == 0:
        return float("nan")
    sr = r.mean() / r.std(ddof=1)
    n = max(len(trial_sharpes), 1)
    var = float(np.var(trial_sharpes, ddof=1)) if n > 1 else 0.0
    if n > 1 and var > 0:
        sr0 = math.sqrt(var) * ((1 - EULER) * N.inv_cdf(1 - 1 / n) + EULER * N.inv_cdf(1 - 1 / (n * math.e)))
    else:
        sr0 = 0.0
    skew = float(r.skew())
    kurt = float(r.kurt()) + 3.0
    denom = math.sqrt(max(1 - skew * sr + (kurt - 1) / 4 * sr**2, 1e-12))
    return float(N.cdf((sr - sr0) * math.sqrt(t - 1) / denom))
