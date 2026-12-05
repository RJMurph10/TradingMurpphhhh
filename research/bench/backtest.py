"""Rebalancing backtest with the timing rules that keep it honest.

- Scores use data up to the close of the rebalance day.
- Trades fill at the NEXT trading day's open.
- Each holding earns open-to-open until the next rebalance's fill.
- A stock whose prices stop (delisted) exits at its last close, and is counted.
- Every change in holdings pays the liquidity-based cost on both sides.
"""
from dataclasses import dataclass

import numpy as np
import pandas as pd

from .config import BacktestConfig
from . import signals as sg


def rebalance_dates(index: pd.DatetimeIndex, freq: str) -> list[pd.Timestamp]:
    s = pd.Series(index, index=index)
    key = index.to_period("M" if freq == "M" else "W-FRI")
    return list(s.groupby(key).last().values)


@dataclass
class Period:
    signal_date: pd.Timestamp
    entry: pd.Timestamp
    exit: pd.Timestamp


def periods(index: pd.DatetimeIndex, freq: str, start=None) -> list[Period]:
    rd = [d for d in rebalance_dates(index, freq) if start is None or d >= pd.Timestamp(start)]
    pos = {d: i for i, d in enumerate(index)}
    out = []
    for a, b in zip(rd[:-1], rd[1:]):
        ia, ib = pos[a] + 1, pos[b] + 1
        if ib >= len(index):
            break
        out.append(Period(a, index[ia], index[ib]))
    return out


def holding_returns(pc: sg.Precomputed, p: Period, names) -> tuple[pd.Series, pd.Series]:
    o_in = pc.open.loc[p.entry, names]
    o_out = pc.open.loc[p.exit, names]
    # last close on or before the exit day, for names that stopped trading
    last_close = pc.close.loc[: p.exit, names].ffill().iloc[-1]
    gone = o_out.isna() & o_in.notna()
    exit_px = o_out.where(~gone, last_close)
    return (exit_px / o_in - 1), gone


def run(pc: sg.Precomputed, cfg: BacktestConfig, fund=None, start=None, log=None) -> dict:
    rows, holdings_log = [], []
    prev_w = pd.Series(dtype=float)
    prev_r = pd.Series(dtype=float)
    for p in periods(pc.close.index, cfg.rebalance, start):
        names = sg.universe(pc, p.signal_date, cfg.universe)
        if len(names) < 20:
            continue
        f = sg.factors(pc, p.signal_date, names, fund)
        score = sg.composite(f, cfg.weights).dropna()
        n = max(1, min(cfg.max_holdings, int(round(len(score) * cfg.top_fraction))))
        picks = score.sort_values(ascending=False).index
        r, gone = holding_returns(pc, p, picks)
        picks = [s for s in picks if pd.notna(r.get(s))][:n]   # must be tradable at the entry open
        if not picks:
            continue
        w = pd.Series(1.0 / len(picks), index=picks)
        # drift last period's weights to today, then trade to the new weights
        if len(prev_w):
            drift = prev_w * (1 + prev_r.reindex(prev_w.index).fillna(0))
            drift = drift / drift.sum()
        else:
            drift = pd.Series(dtype=float)
        allsym = w.index.union(drift.index)
        dw = (w.reindex(allsym, fill_value=0) - drift.reindex(allsym, fill_value=0)).abs()
        dv = pc.dv_med.loc[p.signal_date].reindex(allsym).fillna(0)
        bps = dv.map(cfg.costs.bps)
        cost = float((dw * bps / 1e4).sum())
        gross = float((w * r.reindex(picks)).sum())
        rows.append({"entry": p.entry, "exit": p.exit, "gross": gross, "cost": cost, "net": gross - cost,
                     "turnover": float(dw.sum() / 2), "n": len(picks), "universe": len(names),
                     "delisted_exits": int(gone.reindex(picks).fillna(False).sum())})
        holdings_log.append({"entry": str(p.entry)[:10], "symbols": list(picks)})
        prev_w, prev_r = w, r.reindex(picks)
    df = pd.DataFrame(rows)
    if not df.empty:
        df = df.set_index("entry")
    return {"periods": df, "holdings": holdings_log}


def long_short(pc: sg.Precomputed, rules, freq="M", factor="mom_12_1", q=0.1, start=None) -> pd.Series:
    """Top-decile minus bottom-decile, equal-weight, before costs: the shape of a
    published factor, for checking against the French library."""
    out = {}
    for p in periods(pc.close.index, freq, start):
        names = sg.universe(pc, p.signal_date, rules)
        if len(names) < 50:
            continue
        x = sg.factors(pc, p.signal_date, names)[factor].dropna()
        r, _ = holding_returns(pc, p, x.index)
        x = x[r.notna()]
        k = max(1, int(len(x) * q))
        srt = x.sort_values()
        out[p.entry] = float(r[srt.index[-k:]].mean() - r[srt.index[:k]].mean())
    return pd.Series(out, name=f"{factor}_ls")


def benchmark(pc: sg.Precomputed, symbol: str, freq="M", start=None) -> pd.Series:
    out = {}
    if symbol not in pc.open.columns:
        return pd.Series(dtype=float)
    for p in periods(pc.close.index, freq, start):
        a, b = pc.open.at[p.entry, symbol], pc.open.at[p.exit, symbol]
        if pd.notna(a) and pd.notna(b):
            out[p.entry] = b / a - 1
    return pd.Series(out, name=symbol)


def equal_weight_universe(pc: sg.Precomputed, rules, freq="M", start=None) -> pd.Series:
    out = {}
    for p in periods(pc.close.index, freq, start):
        names = sg.universe(pc, p.signal_date, rules)
        if len(names) < 20:
            continue
        r, _ = holding_returns(pc, p, names)
        out[p.entry] = float(r.dropna().mean())
    return pd.Series(out, name="equal_weight")
