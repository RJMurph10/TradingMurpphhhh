"""Pick a scoring recipe using only the past, then test it on the next period.

The recipes are a short fixed list (each one counts as a trial for the deflated
Sharpe ratio). The last HOLDOUT_MONTHS are never used to choose anything; they
are reported only when asked for with --final, once, at the end of a phase.
"""
import pandas as pd

from .config import BacktestConfig
from . import backtest as bt
from . import metrics as mx

RECIPES = {
    "momentum": {"mom_12_1": 1.0},
    "momentum_blend": {"mom_12_1": 0.5, "mom_6_1": 0.5},
    "momentum_trend": {"mom_12_1": 0.5, "trend_200": 0.5},
    "momentum_growth": {"mom_12_1": 0.5, "growth": 0.5},
    "growth_momentum_quality": {"mom_12_1": 0.4, "growth": 0.3, "profit": 0.3},
    "all_factors": {"mom_12_1": 0.3, "mom_6_1": 0.15, "trend_200": 0.15, "growth": 0.2, "profit": 0.1, "low_vol": 0.1},
}
HOLDOUT_MONTHS = 18
WARMUP_PERIODS = 36


def run_recipes(pc, fund, base: BacktestConfig, start=None, log=print) -> dict[str, pd.DataFrame]:
    out = {}
    for name, w in RECIPES.items():
        cfg = BacktestConfig(rebalance=base.rebalance, top_fraction=base.top_fraction, max_holdings=base.max_holdings,
                             weights=w, universe=base.universe, costs=base.costs)
        out[name] = bt.run(pc, cfg, fund, start)["periods"]
        if log:
            log(f"recipe {name}: {len(out[name])} periods")
    return out


def holdout_start(index: pd.DatetimeIndex) -> pd.Timestamp:
    return index.max() - pd.DateOffset(months=HOLDOUT_MONTHS)


def select(results: dict[str, pd.DataFrame], per_year: float, cutoff: pd.Timestamp) -> tuple[pd.Series, pd.Series]:
    """Walk forward: at each period, use the recipe with the best net Sharpe on
    periods that had already ENDED before this one's entry."""
    net = pd.DataFrame({k: v["net"] for k, v in results.items()}).sort_index()
    exits = pd.DataFrame({k: v["exit"] for k, v in results.items()}).sort_index().iloc[:, 0]
    chosen, rets = {}, {}
    for i, entry in enumerate(net.index):
        if entry >= cutoff or i < WARMUP_PERIODS:
            continue
        past = net[exits < entry]
        sh = past.mean() / past.std(ddof=1)
        best = sh.idxmax()
        chosen[entry], rets[entry] = best, net.at[entry, best]
    return pd.Series(rets, name="walk_forward"), pd.Series(chosen, name="recipe")


def current_choice(results: dict[str, pd.DataFrame], cutoff: pd.Timestamp) -> str:
    net = pd.DataFrame({k: v["net"] for k, v in results.items()}).sort_index()
    past = net[net.index < cutoff]
    return (past.mean() / past.std(ddof=1)).idxmax()
