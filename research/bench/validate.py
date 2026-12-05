"""Milestone 1 check: does our engine reproduce the published momentum factor?

Our top-minus-bottom decile momentum returns (built from Alpaca stock prices)
should move with the French library's momentum factor month by month. The two
are built differently (theirs is value-weighted on all NYSE/AMEX/NASDAQ stocks,
ours is equal-weighted on the 1,000 most traded), so they will not match
exactly; a strong correlation shows our timing and data are right.
"""
import pandas as pd

PASS_CORRELATION = 0.6


def compare(ours: pd.Series, french: pd.DataFrame) -> dict:
    o = ours.copy()
    o.index = pd.DatetimeIndex(o.index).to_period("M").astype(str)
    f = french.set_index("month")["mom"]
    both = pd.concat([o.rename("ours"), f.rename("french")], axis=1, join="inner").dropna()
    if len(both) < 24:
        return {"months": len(both), "passed": False, "reason": "fewer than 24 overlapping months"}
    corr = float(both["ours"].corr(both["french"]))
    return {
        "months": int(len(both)),
        "start": both.index[0],
        "end": both.index[-1],
        "correlation": corr,
        "ours_avg_month": float(both["ours"].mean()),
        "french_avg_month": float(both["french"].mean()),
        "worst_month_ours": both["ours"].idxmin(),
        "worst_month_french": both["french"].idxmin(),
        "passed": corr >= PASS_CORRELATION,
        "series": both,
    }
